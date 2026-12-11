import { migrateDevelopment } from "../server/migrate-development";
const [source, target] = process.argv.slice(2);
if (!source || !target)
  throw new Error(
    "Usage: npm run migrate:development -- /path/to/old/omnireader.sqlite /path/to/NEW-data-directory",
  );
console.log(await migrateDevelopment(source, target));
