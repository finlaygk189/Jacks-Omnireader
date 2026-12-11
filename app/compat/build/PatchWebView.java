/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

import java.nio.file.*;
import java.util.jar.*;
import org.objectweb.asm.*;

public class PatchWebView {
  public static void main(String[] args) throws Exception {
    try (JarFile jar = new JarFile(args[0])) {
      String name = "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider.class";
      byte[] original = jar.getInputStream(jar.getJarEntry(name)).readAllBytes();
      ClassWriter out = new ClassWriter(0);
      int[] count = {0, 0};
      new ClassReader(original)
          .accept(
              new ClassVisitor(Opcodes.ASM9, out) {
                @Override
                public MethodVisitor visitMethod(
                    int access,
                    String method,
                    String descriptor,
                    String signature,
                    String[] exceptions) {
                  if (method.equals("evaluateJavaScript")) {
                    if (!descriptor.equals("(Ljava/lang/String;Landroid/webkit/ValueCallback;)V"))
                      throw new IllegalStateException(descriptor);
                    count[1]++;
                    return new MethodVisitor(Opcodes.ASM9,
                        super.visitMethod(access, method, descriptor, signature, exceptions)) {
                      @Override
                      public void visitCode() {
                        super.visitCode();
                        super.visitVarInsn(Opcodes.ALOAD, 0);
                        super.visitFieldInsn(Opcodes.GETFIELD, "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider", "browser", "Lorg/cef/browser/CefBrowser;");
                        super.visitVarInsn(Opcodes.ALOAD, 1);
                        super.visitMethodInsn(Opcodes.INVOKESTATIC,
                            "omnireader/compat/JavascriptBridge", "script",
                            "(Lorg/cef/browser/CefBrowser;Ljava/lang/String;)Ljava/lang/String;", false);
                        super.visitVarInsn(Opcodes.ASTORE, 1);
                      }
                    };
                  }
                  if (!method.equals("insertVisualStateCallback"))
                    return super.visitMethod(access, method, descriptor, signature, exceptions);
                  if (!descriptor.equals("(JLandroid/webkit/WebView$VisualStateCallback;)V"))
                    throw new IllegalStateException(descriptor);
                  count[0]++;
                  MethodVisitor v =
                      super.visitMethod(access, method, descriptor, signature, exceptions);
                  v.visitCode();
                  v.visitVarInsn(Opcodes.ALOAD, 0);
                  v.visitFieldInsn(
                      Opcodes.GETFIELD,
                      "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider",
                      "browser",
                      "Lorg/cef/browser/CefBrowser;");
                  v.visitVarInsn(Opcodes.ALOAD, 0);
                  v.visitFieldInsn(
                      Opcodes.GETFIELD,
                      "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider",
                      "handler",
                      "Landroid/os/Handler;");
                  v.visitVarInsn(Opcodes.LLOAD, 1);
                  v.visitVarInsn(Opcodes.ALOAD, 3);
                  v.visitMethodInsn(
                      Opcodes.INVOKESTATIC,
                      "omnireader/compat/VisualStateBridge",
                      "await",
                      "(Lorg/cef/browser/CefBrowser;Landroid/os/Handler;JLandroid/webkit/WebView$VisualStateCallback;)V",
                      false);
                  v.visitInsn(Opcodes.RETURN);
                  v.visitMaxs(5, 4);
                  v.visitEnd();
                  return null;
                }

                @Override
                public void visitEnd() {
                  MethodVisitor v =
                      super.visitMethod(
                          Opcodes.ACC_PUBLIC,
                          "omnireaderTouch",
                          "(Landroid/view/MotionEvent;)Z",
                          null,
                          null);
                  v.visitCode();
                  v.visitVarInsn(Opcodes.ALOAD, 0);
                  v.visitFieldInsn(
                      Opcodes.GETFIELD,
                      "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider",
                      "browser",
                      "Lorg/cef/browser/CefBrowser;");
                  v.visitVarInsn(Opcodes.ALOAD, 1);
                  v.visitMethodInsn(
                      Opcodes.INVOKESTATIC,
                      "omnireader/compat/TouchBridge",
                      "dispatch",
                      "(Lorg/cef/browser/CefBrowser;Landroid/view/MotionEvent;)Z",
                      false);
                  v.visitInsn(Opcodes.IRETURN);
                  v.visitMaxs(2, 2);
                  v.visitEnd();
                  super.visitEnd();
                }
              },
              0);
      if (count[0] != 1 || count[1] != 1) throw new IllegalStateException("Unexpected provider method count");
      Path target = Path.of(args[1], name);
      Files.createDirectories(target.getParent());
      Files.write(target, out.toByteArray());
      patchChapterCompletion(jar, args[1]);
      patchResources(jar, args[1]);
      patchTouch(jar, args[1]);
      PatchOffscreen.patch(jar, args[1]);
    }
  }

  private static void patchChapterCompletion(JarFile jar, String directory) throws Exception {
    String name = "suwayomi/tachidesk/manga/impl/Chapter.class";
    ClassWriter out = new ClassWriter(0);
    new ClassReader(jar.getInputStream(jar.getJarEntry(name)).readAllBytes()).accept(new ClassVisitor(Opcodes.ASM9, out) {
      @Override public MethodVisitor visitMethod(int access,String method,String desc,String sig,String[] errors) {
        MethodVisitor base=super.visitMethod(access,method,desc,sig,errors);
        if(!method.equals("updateChapterListDatabase")) return base;
        return new MethodVisitor(Opcodes.ASM9,base){
          @Override public void visitCode(){super.visitCode();super.visitVarInsn(Opcodes.ALOAD,1);super.visitMethodInsn(Opcodes.INVOKESTATIC,"omnireader/compat/ChapterStream","finish","(Lorg/jetbrains/exposed/v1/core/ResultRow;)V",false);}
        };
      }
    },0);
    Path target=Path.of(directory,name);Files.createDirectories(target.getParent());Files.write(target,out.toByteArray());
  }

  private static void patchTouch(JarFile jar, String directory) throws Exception {
    for (String owner :
        new String[] {
          "android/webkit/WebView",
          "android/view/InputEvent",
          "android/view/MotionEvent",
          "android/view/MotionEvent$PointerCoords",
          "android/view/MotionEvent$PointerProperties"
        }) {
      final String cls = owner;
      ClassWriter out = new ClassWriter(0);
      new ClassReader(
              cls.equals("android/webkit/WebView")
                  ? Files.readAllBytes(Path.of(directory, cls + ".class"))
                  : jar.getInputStream(jar.getJarEntry(cls + ".class")).readAllBytes())
          .accept(
              new ClassVisitor(Opcodes.ASM9, out) {
                @Override
                public MethodVisitor visitMethod(
                    int access, String name, String desc, String sig, String[] errors) {
                  MethodVisitor v = super.visitMethod(access, name, desc, sig, errors);
                  boolean constructor =
                      name.equals("<init>") && desc.equals("()V") && cls.startsWith("android/");
                  boolean factory =
                      cls.equals("android/view/MotionEvent")
                          && name.equals("obtain")
                          && desc.equals(
                              "(JJII[Landroid/view/MotionEvent$PointerProperties;[Landroid/view/MotionEvent$PointerCoords;IIFFIIII)Landroid/view/MotionEvent;");
                  if (cls.equals("android/webkit/WebView")
                      && name.equals("onTouchEvent")
                      && desc.equals("(Landroid/view/MotionEvent;)Z")) {
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitMethodInsn(
                        Opcodes.INVOKEVIRTUAL,
                        "android/webkit/WebView",
                        "getWebViewProvider",
                        "()Landroid/webkit/WebViewProvider;",
                        false);
                    v.visitTypeInsn(
                        Opcodes.CHECKCAST, "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider");
                    v.visitVarInsn(Opcodes.ALOAD, 1);
                    v.visitMethodInsn(
                        Opcodes.INVOKEVIRTUAL,
                        "xyz/nulldev/androidcompat/webkit/KcefWebViewProvider",
                        "omnireaderTouch",
                        "(Landroid/view/MotionEvent;)Z",
                        false);
                    v.visitInsn(Opcodes.IRETURN);
                    v.visitMaxs(2, 2);
                    v.visitEnd();
                    return null;
                  }
                  String helper = null, result = null;
                  if (cls.equals("android/view/MotionEvent")) {
                    if ((name.equals("getX") || name.equals("getY")) && desc.equals("()F")) {
                      helper = name.equals("getX") ? "x" : "y";
                      result = "F";
                    }
                    if ((name.equals("getAction") || name.equals("getActionMasked"))
                        && desc.equals("()I")) {
                      helper = "action";
                      result = "I";
                    }
                    if (name.equals("getEventTime") && desc.equals("()J")) {
                      helper = "time";
                      result = "J";
                    }
                    if (name.equals("recycle") && desc.equals("()V")) {
                      helper = "recycle";
                      result = "V";
                    }
                  }
                  if (!constructor && !factory && helper == null) return v;
                  v.visitCode();
                  if (constructor) {
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitMethodInsn(
                        Opcodes.INVOKESPECIAL,
                        cls.equals("android/view/MotionEvent")
                            ? "android/view/InputEvent"
                            : "java/lang/Object",
                        "<init>",
                        "()V",
                        false);
                    v.visitInsn(Opcodes.RETURN);
                    v.visitMaxs(1, 1);
                  } else if (factory) {
                    v.visitTypeInsn(Opcodes.NEW, "android/view/MotionEvent");
                    v.visitInsn(Opcodes.DUP);
                    v.visitMethodInsn(
                        Opcodes.INVOKESPECIAL, "android/view/MotionEvent", "<init>", "()V", false);
                    v.visitVarInsn(Opcodes.ILOAD, 4);
                    v.visitVarInsn(Opcodes.LLOAD, 2);
                    v.visitVarInsn(Opcodes.ALOAD, 7);
                    v.visitMethodInsn(
                        Opcodes.INVOKESTATIC,
                        "omnireader/compat/TouchBridge",
                        "initialize",
                        "(Landroid/view/MotionEvent;IJ[Landroid/view/MotionEvent$PointerCoords;)Landroid/view/MotionEvent;",
                        false);
                    v.visitInsn(Opcodes.ARETURN);
                    v.visitMaxs(5, 16);
                  } else {
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitMethodInsn(
                        Opcodes.INVOKESTATIC,
                        "omnireader/compat/TouchBridge",
                        helper,
                        "(Landroid/view/MotionEvent;)" + result,
                        false);
                    v.visitInsn(
                        result.equals("V")
                            ? Opcodes.RETURN
                            : result.equals("I")
                                ? Opcodes.IRETURN
                                : result.equals("J") ? Opcodes.LRETURN : Opcodes.FRETURN);
                    v.visitMaxs(2, 1);
                  }
                  v.visitEnd();
                  return null;
                }
              },
              0);
      Path target = Path.of(directory, cls + ".class");
      Files.createDirectories(target.getParent());
      Files.write(target, out.toByteArray());
    }
  }

  private static void patchResources(JarFile jar, String directory) throws Exception {
    for (String owner :
        new String[] {
          "android/webkit/WebView", "android/content/res/Resources", "android/util/DisplayMetrics"
        }) {
      ClassWriter out = new ClassWriter(0);
      new ClassReader(jar.getInputStream(jar.getJarEntry(owner + ".class")).readAllBytes())
          .accept(
              new ClassVisitor(Opcodes.ASM9, out) {
                @Override
                public MethodVisitor visitMethod(
                    int access, String name, String desc, String sig, String[] errors) {
                  if (owner.equals("android/webkit/WebView") && name.equals("getResources"))
                    throw new IllegalStateException(
                        "Unexpected existing WebView resources override");
                  MethodVisitor v = super.visitMethod(access, name, desc, sig, errors);
                  if (!owner.equals("android/webkit/WebView") && name.equals("<init>")) {
                    if (!desc.equals(
                        owner.endsWith("Resources")
                            ? "(Landroid/content/res/AssetManager;Landroid/util/DisplayMetrics;Landroid/content/res/Configuration;)V"
                            : "()V"))
                      throw new IllegalStateException("Unexpected resources constructor");
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitMethodInsn(
                        Opcodes.INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
                    v.visitInsn(Opcodes.RETURN);
                    v.visitMaxs(1, owner.endsWith("Resources") ? 4 : 1);
                    v.visitEnd();
                    return null;
                  }
                  return v;
                }

                @Override
                public void visitEnd() {
                  if (owner.equals("android/webkit/WebView")) {
                    MethodVisitor touch =
                        super.visitMethod(
                            Opcodes.ACC_PUBLIC,
                            "dispatchTouchEvent",
                            "(Landroid/view/MotionEvent;)Z",
                            null,
                            null);
                    touch.visitCode();
                    touch.visitVarInsn(Opcodes.ALOAD, 0);
                    touch.visitVarInsn(Opcodes.ALOAD, 1);
                    touch.visitMethodInsn(
                        Opcodes.INVOKEVIRTUAL,
                        "android/webkit/WebView",
                        "onTouchEvent",
                        "(Landroid/view/MotionEvent;)Z",
                        false);
                    touch.visitInsn(Opcodes.IRETURN);
                    touch.visitMaxs(2, 2);
                    touch.visitEnd();
                    MethodVisitor v =
                        super.visitMethod(
                            Opcodes.ACC_PUBLIC,
                            "getResources",
                            "()Landroid/content/res/Resources;",
                            null,
                            null);
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitMethodInsn(
                        Opcodes.INVOKESTATIC,
                        "omnireader/compat/BrowserResources",
                        "forView",
                        "(Landroid/webkit/WebView;)Landroid/content/res/Resources;",
                        false);
                    v.visitInsn(Opcodes.ARETURN);
                    v.visitMaxs(1, 1);
                    v.visitEnd();
                  }
                  super.visitEnd();
                }
              },
              0);
      Path target = Path.of(directory, owner + ".class");
      Files.createDirectories(target.getParent());
      Files.write(target, out.toByteArray());
    }
  }
}
