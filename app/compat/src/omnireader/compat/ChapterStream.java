/* Copyright (C) OmniReader contributors. MPL-2.0; see LICENSE-MPL-2.0. */
package omnireader.compat;

import android.content.SharedPreferences;
import eu.kanade.tachiyomi.source.ConfigurableSource;
import eu.kanade.tachiyomi.source.Source;
import java.lang.ref.WeakReference;
import java.net.URI;
import java.sql.*;
import java.util.*;
import java.util.concurrent.*;
import org.cef.browser.CefBrowser;
import org.jetbrains.exposed.v1.core.ResultRow;
import org.jetbrains.exposed.v1.jdbc.transactions.TransactionsKt;
import org.json.*;
import suwayomi.tachidesk.manga.model.table.MangaTable;

/** Publishes observed Comix rows while the unmodified extension walks its list.
 * Inserts only: existing native IDs, pages, read/bookmark state are never rewritten.
 * The original final update is fenced against these inserts, then runs normally. */
public final class ChapterStream {
  private static final ScheduledExecutorService WORK = Executors.newSingleThreadScheduledExecutor(r -> {
    Thread thread = new Thread(r, "omnireader-chapter-stream"); thread.setDaemon(true); return thread;
  });
  private static final Map<CefBrowser, Job> WATCHED = Collections.synchronizedMap(new WeakHashMap<>());
  private static final ConcurrentMap<Integer, Job> ACTIVE = new ConcurrentHashMap<>();
  private ChapterStream() {}

  public static void observe(CefBrowser browser, String script) {
    if (browser == null || !script.contains("__comixA1ChaptersStarted")) return;
    synchronized (WATCHED) {
      if (WATCHED.containsKey(browser)) return;
      Job job = new Job(browser); WATCHED.put(browser, job);
      WORK.schedule(job::poll, 250, TimeUnit.MILLISECONDS);
    }
  }
  public static void finish(ResultRow row) {
    if (row == null) return; // Kotlin coroutine resume calls pass null arguments.
    int id = row.get(MangaTable.INSTANCE.getId()).getValue();
    Job job = ACTIVE.remove(id);
    if (job != null) synchronized (job) { job.stopped = true; }
  }
  private interface SqlWork<T> { T run(Connection connection) throws Exception; }
  private static <T> T sql(SqlWork<T> work) {
    return TransactionsKt.transaction(null, null, null, transaction -> {
      try { return work.run((Connection) transaction.getConnection().getConnection()); }
      catch (Exception error) { throw new IllegalStateException(error); }
    });
  }
  private static String checkedSlug(String url) {
    try {
      URI uri = URI.create(url);
      if (!"https".equals(uri.getScheme()) || !("comix.to".equals(uri.getHost()) || "comix.ws".equals(uri.getHost()))) return null;
      return uri.getPath().matches("/title/[a-z0-9-]+") ? uri.getPath().substring(7) : null;
    } catch (Exception error) { return null; }
  }
  @SuppressWarnings("unchecked")
  private static Source cachedSource(long id) throws Exception {
    var type = Class.forName("suwayomi.tachidesk.manga.impl.util.source.GetSource");
    var field = type.getDeclaredField("sourceCache"); field.setAccessible(true);
    return ((Map<Long, Source>) field.get(null)).get(id);
  }
  private static class Job {
    final WeakReference<CefBrowser> browser;
    boolean stopped;
    final Set<String> published = new HashSet<>();
    int mangaId;
    String slug;
    Set<String> blacklist = new HashSet<>();
    Job(CefBrowser browser) { this.browser = new WeakReference<>(browser); }
    synchronized void stop() { stopped = true; ACTIVE.remove(mangaId, this); }
    void poll() {
      CefBrowser current = browser.get();
      synchronized (this) { if (stopped || current == null || current.isClosing()) { stop(); return; } }
      String path = checkedSlug(current.getURL());
      if (path == null) { if (slug != null) { stop(); return; } WORK.schedule(this::poll, 750, TimeUnit.MILLISECONDS); return; }
      if (slug != null && !path.equals(slug)) {
        if (!path.split("-")[0].equals(slug.split("-")[0])) { stop(); return; }
        slug = path; // The site's ordinary canonical-title redirect adds a slug.
      }
      try {
        if (mangaId == 0 && !bind(path)) return;
        String expression = "JSON.stringify((()=>{const raw=document.querySelector('script#initial-data')?.textContent;const d=raw?JSON.parse(raw):{};const rows=[];for(const a of document.querySelectorAll('li a[href]')){const u=new URL(a.href);const m=/^\\/title\\/([^/]+)\\/(\\d+)-chapter-([0-9.]+)(?:-[a-z0-9-]+)?$/.exec(u.pathname);if(!m||m[1]!==" + JSONObject.quote(slug) + ")continue;const li=a.closest('li');const g=li.querySelector('a[href^=\"/groups/\"],a[href^=\"/u/\"]');rows.push({url:u.pathname.slice(1),id:Number(m[2]),number:Number(m[3]),name:Array.from(a.children).slice(1).map(e=>e.textContent.trim()).join(' '),group:g?.textContent.trim()||'Unknown',groupId:Number(g?.getAttribute('href')?.match(/^\\/groups\\/(\\d+)/)?.[1]||0)});}return{url:location.href,rows,queries:d.queries||{}};})())";
        String params = new JSONObject().put("expression", expression).put("returnByValue", true).toString();
        current.getDevToolsClient().executeDevToolsMethod("Runtime.evaluate", params)
          .orTimeout(5, TimeUnit.SECONDS).whenComplete((result, error) -> WORK.execute(() -> {
            try {
              if (error == null && result != null) {
                JSONObject value = new JSONObject(result).getJSONObject("result");
                if (value.has("value")) publish(new JSONObject(value.getString("value")));
              }
            } catch (Exception failure) { System.err.println("OmniReader: chapter stream unavailable; original source update remains active."); }
            synchronized (this) { if (!stopped) WORK.schedule(this::poll, 1000, TimeUnit.MILLISECONDS); }
          }));
      } catch (Exception error) { synchronized (this) { stopped = true; } System.err.println("OmniReader: chapter stream unavailable; original source update remains active."); }
    }
    boolean bind(String path) throws Exception {
      long[] match = sql(connection -> {
        try (PreparedStatement query = connection.prepareStatement("SELECT ID,SOURCE FROM MANGA WHERE URL=? OR URL=? OR URL=?")) {
          query.setString(1, "/" + path); query.setString(2, "/" + path.split("-")[0]); query.setString(3, "title/" + path);
          try (ResultSet rows = query.executeQuery()) { if (rows.next()) return new long[]{rows.getInt(1), rows.getLong(2)}; }
        } return null;
      });
      if (match == null) return false;
      Source source = cachedSource(match[1]);
      if (!(source instanceof ConfigurableSource) || !"Comix".equals(source.getName())) return false;
      SharedPreferences prefs = ((ConfigurableSource) source).getSourcePreferences();
      // A partial page cannot decide which duplicate is globally best. Preserve
      // that configured source behavior instead of publishing a wrong edition.
      if (prefs.getBoolean("pref_deduplicate_chapters", false)) return false;
      for (String item : prefs.getString("pref_scanlator_blacklist", "").split(",")) blacklist.add(item.trim().toLowerCase(Locale.ROOT));
      mangaId = (int) match[0]; slug = path; Job previous = ACTIVE.put(mangaId, this); if (previous != null) previous.stop(); return true;
    }
    synchronized void publish(JSONObject data) {
      if (stopped || !slug.equals(checkedSlug(data.optString("url")))) return;
      JSONArray rows = data.optJSONArray("rows"); if (rows == null || rows.length() == 0 || rows.length() > 500) return;
      boolean fresh = false;
      for (int i=0;i<rows.length();i++) if (!published.contains(rows.getJSONObject(i).optString("url"))) fresh = true;
      if (!fresh) return;
      sql(connection -> {
        int next = 1;
        try (PreparedStatement q = connection.prepareStatement("SELECT COALESCE(MAX(SOURCE_ORDER),0)+1 FROM CHAPTER WHERE MANGA=?")) { q.setInt(1,mangaId); try(ResultSet r=q.executeQuery()){r.next();next=r.getInt(1);} }
        String insert = "INSERT INTO CHAPTER (MANGA,URL,NAME,CHAPTER_NUMBER,SCANLATOR,DATE_UPLOAD,SOURCE_ORDER,MEMO) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM CHAPTER WHERE MANGA=? AND URL=?)";
        try (PreparedStatement q=connection.prepareStatement(insert)) {
          for(int i=rows.length()-1;i>=0;i--){JSONObject item=rows.getJSONObject(i);String url=item.optString("url"),group=item.optString("group");double number=item.optDouble("number",-1);int siteId=item.optInt("id");
            if(published.contains(url) || !url.startsWith("title/"+slug+"/") || !url.matches("title/[a-z0-9-]+/[0-9]+-chapter-[0-9.]+(?:-[a-z0-9-]+)?") || siteId<1 || !Double.isFinite(number)||number<0 || blacklist.contains(group.toLowerCase(Locale.ROOT)) || blacklist.contains(String.valueOf(item.optInt("groupId"))))continue;
            String name="Chapter "+item.get("number")+(item.optString("name").isBlank()?"":": "+item.getString("name"));
            JSONObject memo=new JSONObject().put("chapterId",siteId).put("groupId",item.optInt("groupId"));
            q.setInt(1,mangaId);q.setString(2,url);q.setString(3,name.substring(0,Math.min(512,name.length())));q.setFloat(4,(float)number);q.setString(5,group.substring(0,Math.min(256,group.length())));q.setLong(6,0);q.setInt(7,next++);q.setString(8,memo.toString());q.setInt(9,mangaId);q.setString(10,url);q.executeUpdate();
          }
        }
        JSONObject queries=data.optJSONObject("queries");
        if(queries!=null) for(String key:queries.keySet()){
          JSONObject info=queries.optJSONObject(key);if(info==null||!key.contains("\"detail\"")||!(slug.equals(info.optString("hid")) || slug.startsWith(info.optString("hid")+"-")))continue;
          try(PreparedStatement q=connection.prepareStatement("UPDATE MANGA SET DESCRIPTION=COALESCE(DESCRIPTION,?),AUTHOR=COALESCE(AUTHOR,?) WHERE ID=?")){
            q.setString(1,info.optString("synopsis"));JSONArray authors=info.optJSONArray("authors");List<String> names=new ArrayList<>();if(authors!=null)for(int i=0;i<authors.length();i++)names.add(authors.getJSONObject(i).optString("title"));q.setString(2,String.join(", ",names));q.setInt(3,mangaId);q.executeUpdate();
          }
        }
        return null;
      });
      for (int i=0;i<rows.length();i++) published.add(rows.getJSONObject(i).optString("url"));
    }
  }
}
