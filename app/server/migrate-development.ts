import { DatabaseSync, backup } from "node:sqlite";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { openDatabase, transaction } from "./db";
import {
  DEFAULT_PREFERENCES,
  type Title,
  type Chapter,
  type ChapterContent,
  type Progress,
} from "../shared/types";

/** Convert into a NEW directory, retaining a complete snapshot of the source. */
export async function migrateDevelopment(
  sourceFile: string,
  destination: string,
) {
  const source = new DatabaseSync(resolve(sourceFile), { readOnly: true });
  const target = resolve(destination);
  let created = false;
  let db: ReturnType<typeof openDatabase> | undefined;
  const iso = (n: number) => new Date(n || 0).toISOString();
  try {
    const columns = source.prepare("PRAGMA table_info(library)").all();
    if (!columns.some((c) => c.name === "book_json"))
      throw new Error(
        "Expected an omnireader-development database. Preview databases need no conversion.",
      );
    mkdirSync(target, { mode: 0o700 });
    created = true;
    await backup(source, join(target, "legacy-development.sqlite"));
    db = openDatabase(target);
    const output = db;
    const urls = new Map<string, string>();
    const titles = new Map<string, Title>();
    const chapterIds = new Map<string, string>();
    const preferences = (p: any) => ({
      ...DEFAULT_PREFERENCES,
      theme: p.theme,
      fontSize: p.fontSize,
      lineHeight: p.lineHeight,
      fontFamily: p.font === "sans" ? "system-ui" : "Georgia",
      readingWidth: p.width,
      paragraphSpacing: p.paragraphSpacing,
      comicMode: p.mode,
      direction: p.direction,
      fit: p.fit,
      pageGap: p.gap,
      zoom: p.zoom,
    });
    const title = (b: any): Title => ({
      id: b.id,
      providerId: b.provider === "gutendex" ? "gutenberg" : b.provider,
      sourceId: b.sourceId,
      title: b.title,
      description: b.description,
      coverUrl: urls.get(b.cover) || b.cover,
      format: b.format === "comic" ? "manga" : b.format,
      authors: b.author ? [b.author] : [],
      genres: b.tags || [],
      languages: [b.language || "en"],
      status: b.status,
      year: b.year,
      url: b.sourceUrl || undefined,
    });
    transaction(output, () => {
      for (const u of source.prepare("SELECT * FROM users").all() as any[])
        output
          .prepare("INSERT INTO users VALUES(?,?,?,?,?)")
          .run(
            u.id,
            u.email,
            u.email.split("@")[0],
            u.password_hash,
            iso(u.created_at),
          );
      // Sessions are intentionally revoked, but remain in the untouched snapshot.
      for (const row of source
        .prepare("SELECT * FROM imports")
        .all() as any[]) {
        const detail = JSON.parse(row.detail);
        const book = title(detail.book);
        if (!/^[a-zA-Z0-9_-]+$/.test(row.id))
          throw new Error("Invalid legacy import identifier.");
        const dir = join(target, "uploads", row.id);
        mkdirSync(dir, { recursive: true, mode: 0o700 });
        for (const a of source
          .prepare("SELECT * FROM assets WHERE import_id=?")
          .all(row.id) as any[]) {
          const ext = (
            {
              "image/png": "png",
              "image/jpeg": "jpg",
              "image/webp": "webp",
              "image/gif": "gif",
            } as Record<string, string>
          )[a.mime];
          if (!ext || !/^[a-zA-Z0-9_-]+$/.test(a.id))
            throw new Error(
              "Unsupported legacy asset. Original retained; conversion cancelled.",
            );
          const name = `${a.id}.${ext}`;
          writeFileSync(join(dir, name), a.data, { mode: 0o600, flag: "wx" });
          urls.set(`/api/assets/${a.id}`, `/api/files/${row.id}/${name}`);
        }
        book.coverUrl = urls.get(detail.book.cover) || detail.book.cover;
        const chapters: Chapter[] = detail.chapters.map((c: any) => ({
          id: `local:${row.id}:${c.id}`,
          sourceId: `${row.id}:${c.id}`,
          titleId: book.id,
          title: c.title,
          number: Number(c.number) || 0,
          language: c.language || "en",
          group: c.group,
          readable: true,
          offlineAllowed: true,
        }));
        output
          .prepare("INSERT INTO imported_books VALUES(?,?,?,?)")
          .run(
            book.id,
            row.user_id,
            JSON.stringify(book),
            JSON.stringify(chapters),
          );
        for (const c of source
          .prepare("SELECT * FROM imported_chapters WHERE import_id=?")
          .all(row.id) as any[]) {
          const old = JSON.parse(c.content);
          const chapter = chapters.find(
            (x) => x.id === `local:${row.id}:${c.chapter_id}`,
          );
          if (!chapter) throw new Error("Legacy chapter metadata missing.");
          let html = old.html;
          for (const [before, after] of urls)
            html = html?.split(before).join(after);
          const content: ChapterContent = {
            kind: old.kind,
            chapter,
            html,
            pages: old.pages?.map((url: string) => ({
              url: urls.get(url) || url,
            })),
          };
          output
            .prepare("INSERT INTO chapter_contents VALUES(?,?,?,?)")
            .run(chapter.id, book.id, row.user_id, JSON.stringify(content));
          chapterIds.set(
            `${row.user_id}:${book.id}:${c.chapter_id}`,
            chapter.id,
          );
        }
        titles.set(`${row.user_id}:${book.id}`, book);
      }
      for (const row of source
        .prepare("SELECT * FROM library")
        .all() as any[]) {
        const b = JSON.parse(row.book_json);
        let t = titles.get(`${row.user_id}:${b.id}`) || title(b);
        const cached = ["gutenberg", "gutendex"].includes(b.provider)
          ? source
              .prepare("SELECT data FROM provider_cache WHERE cache_key=?")
              .get(`novel:${b.sourceId}`)
          : undefined;
        let linked: Title[] = [];
        if (cached) {
          const parts = JSON.parse(String(cached.data)) as {
            title: string;
            html: string;
          }[];
          const original = {
            ...t,
            id: `gutenberg:${b.sourceId}`,
            providerId: "gutenberg",
          };
          const archiveId = randomUUID();
          t = {
            ...t,
            id: `local:${archiveId}`,
            providerId: "local",
            sourceId: archiveId,
            title: `${t.title} (preserved edition)`,
          };
          linked = [original];
          const chapters: Chapter[] = parts.map((part, i) => ({
            id: `local:${archiveId}:${i}`,
            sourceId: `${archiveId}:${i}`,
            titleId: t.id,
            title: part.title,
            number: i + 1,
            language: "en",
            readable: true,
            offlineAllowed: true,
          }));
          output
            .prepare("INSERT INTO imported_books VALUES(?,?,?,?)")
            .run(
              t.id,
              row.user_id,
              JSON.stringify(t),
              JSON.stringify(chapters),
            );
          for (const [i, part] of parts.entries()) {
            output
              .prepare("INSERT INTO chapter_contents VALUES(?,?,?,?)")
              .run(
                chapters[i].id,
                t.id,
                row.user_id,
                JSON.stringify({
                  kind: "text",
                  chapter: chapters[i],
                  html: part.html,
                }),
              );
            chapterIds.set(`${row.user_id}:${b.id}:${i}`, chapters[i].id);
          }
        }
        if (t.providerId === "gutenberg") t.id = `gutenberg:${t.sourceId}`;
        titles.set(`${row.user_id}:${b.id}`, t);
        output
          .prepare("INSERT INTO library VALUES(?,?,?,?,?,?,?,?,?,?,?)")
          .run(
            randomUUID(),
            row.user_id,
            t.id,
            JSON.stringify(t),
            row.status,
            row.favorite,
            "[]",
            row.collections,
            JSON.stringify(linked),
            iso(row.added_at),
            iso(row.last_read_at || row.added_at),
          );
      }
      const chapterId = (userId: string, bookId: string, old: string) =>
        chapterIds.get(`${userId}:${bookId}:${old}`) ||
        (bookId.startsWith("mangadex:")
          ? `mangadex:${old}`
          : `gutenberg:${bookId.split(":")[1]}-${old}`);
      for (const row of source
        .prepare("SELECT * FROM progress ORDER BY updated_at ASC")
        .all() as any[]) {
        const t = titles.get(`${row.user_id}:${row.book_id}`);
        if (!t) continue;
        const p: Progress = {
          titleId: t.id,
          chapterId: chapterId(row.user_id, row.book_id, row.chapter_id),
          position: row.position,
          page: row.page,
          completed: !!row.completed,
          updatedAt: iso(row.updated_at),
          revision: row.revision || 1,
          deviceId: "development-migration",
          ...(t.providerId === "local" && t.format === "novel"
            ? { textAnchor: row.page }
            : {}),
        };
        output
          .prepare(
            "INSERT INTO progress VALUES(?,?,?,?,?,?) ON CONFLICT(user_id,title_id) DO UPDATE SET chapter_id=excluded.chapter_id,data_json=excluded.data_json,revision=excluded.revision,updated_at=excluded.updated_at",
          )
          .run(
            row.user_id,
            t.id,
            p.chapterId,
            JSON.stringify(p),
            p.revision,
            p.updatedAt,
          );
        output
          .prepare("INSERT OR REPLACE INTO reading_history VALUES(?,?,?,?,?)")
          .run(row.user_id, p.chapterId, t.id, JSON.stringify(p), p.updatedAt);
      }
      for (const b of source
        .prepare("SELECT * FROM bookmarks")
        .all() as any[]) {
        const t = titles.get(`${b.user_id}:${b.book_id}`);
        if (t)
          output
            .prepare("INSERT INTO bookmarks VALUES(?,?,?,?,?,?,?,?)")
            .run(
              b.id,
              b.user_id,
              t.id,
              chapterId(b.user_id, b.book_id, b.chapter_id),
              b.position,
              b.page,
              b.label,
              iso(b.created_at),
            );
      }
      for (const p of source
        .prepare("SELECT * FROM preferences")
        .all() as any[])
        output
          .prepare("INSERT INTO preferences VALUES(?,?)")
          .run(p.user_id, JSON.stringify(preferences(JSON.parse(p.data))));
      for (const p of source
        .prepare("SELECT * FROM provider_settings")
        .all() as any[])
        if (p.provider_id !== "gutendex")
          output
            .prepare("INSERT INTO provider_settings VALUES(?,?,?)")
            .run(
              p.user_id,
              p.provider_id,
              JSON.stringify({
                enabled: !!p.enabled,
                priority: p.priority,
                language: "en",
              }),
            );
    });
    writeFileSync(
      join(target, "MIGRATION-NOTES.txt"),
      "Original database: legacy-development.sqlite (complete snapshot, including provider cache and all original records). Sessions were revoked: sign in with the same password. Original browser downloads/pending progress are not erased or automatically converted; sync the old app before switching. Imported chapter IDs and all chapter history were converted. Online novel sections can differ between versions: the original positions and cached text remain in the snapshot. Keep the source database and browser profile.\n",
      { mode: 0o600 },
    );
    return {
      users: Number(db.prepare("SELECT COUNT(*) AS n FROM users").get()!.n),
      titles: Number(db.prepare("SELECT COUNT(*) AS n FROM library").get()!.n),
    };
  } catch (error) {
    db?.close();
    db = undefined;
    if (created) rmSync(target, { recursive: true, force: true });
    throw error;
  } finally {
    db?.close();
    source.close();
  }
}
