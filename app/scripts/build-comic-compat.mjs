// Reproducible developer build. Runtime users use the checked-in small overlay.
// Requires Java 21+, the pinned engine JAR and Eclipse ECJ 3.42.0.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
const jar = resolve(process.env.OMNI_RUNTIME_JAR || 'work/suwayomi-server.jar');
const ecj = resolve(process.env.OMNI_ECJ_JAR || 'work/ecj.jar');
const hash = async (p) =>
  createHash('sha256')
    .update(await readFile(p))
    .digest('hex');
if ((await hash(jar)) !== 'af9feb20af9d7ebe9e30769e6c6ebc7fc7ab1c447388d42e0280b1da5fe07bfd')
  throw Error('Unexpected engine JAR');
if ((await hash(ecj)) !== '29f6d3918ee02db4400c103bc25dd90a22491c3a395867d9393070cb96a7dd29')
  throw Error('Unexpected compiler');
const output = resolve('work/comic-compat-build');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
function java(args) {
  const r = spawnSync(process.env.OMNIREADER_JAVA || 'java', args, {
    encoding: 'utf8',
  });
  if (r.status !== 0) throw Error(r.stderr || r.stdout || 'Java failed');
}
java([
  '-jar',
  ecj,
  '-source',
  '21',
  '-target',
  '21',
  '-cp',
  jar,
  '-d',
  output,
  'compat/src/omnireader/compat/VisualStateBridge.java',
  'compat/src/omnireader/compat/JavascriptBridge.java',
  'compat/src/omnireader/compat/ChapterStream.java',
  'compat/src/omnireader/compat/BrowserResources.java',
  'compat/src/omnireader/compat/TouchBridge.java',
  'compat/src/omnireader/compat/OffscreenHost.java',
  'compat/src/android/os/HandlerThread.java',
  'compat/build/PatchWebView.java',
  'compat/build/PatchOffscreen.java',
]);
java([
  '-cp',
  [output, jar].join(process.platform === 'win32' ? ';' : ':'),
  'PatchWebView',
  jar,
  output,
]);
const zip = new JSZip();
for (const p of [
  'omnireader/compat/VisualStateBridge.class',
  'omnireader/compat/JavascriptBridge.class',
  'omnireader/compat/ChapterStream.class',
  'omnireader/compat/ChapterStream$SqlWork.class',
  'omnireader/compat/ChapterStream$Job.class',
  'suwayomi/tachidesk/manga/impl/Chapter.class',
  'omnireader/compat/BrowserResources.class',
  'omnireader/compat/TouchBridge.class',
  'omnireader/compat/OffscreenHost.class',
  'omnireader/compat/OffscreenHost$Parent.class',
  'android/os/HandlerThread.class',
  'xyz/nulldev/androidcompat/webkit/KcefWebViewProvider.class',
  'android/webkit/WebView.class',
  'android/content/res/Resources.class',
  'android/util/DisplayMetrics.class',
  'android/view/InputEvent.class',
  'android/view/MotionEvent.class',
  'android/view/MotionEvent$PointerCoords.class',
  'android/view/MotionEvent$PointerProperties.class',
  'android/media/ImageReader.class',
  'android/hardware/display/DisplayManager.class',
  'android/hardware/display/VirtualDisplay.class',
  'android/view/Display.class',
  'android/app/Presentation.class',
  'android/app/Dialog.class',
  'android/view/View.class',
  'android/view/ViewGroup$LayoutParams.class',
  'xyz/nulldev/androidcompat/androidimpl/CustomContext.class',
])
  zip.file(p, await readFile(join(output, p)), {
    date: new Date('1980-01-01T00:00:00Z'),
    createFolders: false,
  });
zip.file(
  'META-INF/NOTICE',
  await readFile('compat/NOTICE'),
  { date: new Date('1980-01-01T00:00:00Z'), createFolders: false },
);
await writeFile(
  'compat/comic-webview.jar',
  await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  }),
);
console.log('Compatibility JAR SHA256:', await hash('compat/comic-webview.jar'));
