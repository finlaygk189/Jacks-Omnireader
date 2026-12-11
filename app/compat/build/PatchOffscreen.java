/*
 * Copyright (C) OmniReader contributors
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. See ../LICENSE-MPL-2.0 or https://mozilla.org/MPL/2.0/.
 */

import java.nio.file.*;
import java.util.jar.*;
import org.objectweb.asm.*;

/** Retains the SDK class APIs; replaces only the CEF offscreen host operations. */
public final class PatchOffscreen {
  public static void patch(JarFile jar, String directory) throws Exception {
    String[] owners = {
      "android/media/ImageReader",
      "android/hardware/display/DisplayManager",
      "android/hardware/display/VirtualDisplay",
      "android/view/Display",
      "android/app/Presentation",
      "android/app/Dialog",
      "android/view/View",
      "android/view/ViewGroup$LayoutParams",
      "android/webkit/WebView",
      "xyz/nulldev/androidcompat/androidimpl/CustomContext"
    };
    for (String owner : owners) {
      Path file = Path.of(directory, owner + ".class");
      byte[] original =
          Files.exists(file)
              ? Files.readAllBytes(file)
              : jar.getInputStream(jar.getJarEntry(owner + ".class")).readAllBytes();
      ClassWriter out = new ClassWriter(0);
      new ClassReader(original)
          .accept(
              new ClassVisitor(Opcodes.ASM9, out) {
                @Override
                public MethodVisitor visitMethod(
                    int access, String name, String desc, String sig, String[] errors) {
                  boolean constructor =
                      (owner.equals("android/media/ImageReader")
                              || owner.equals("android/hardware/display/DisplayManager")
                              || owner.equals("android/hardware/display/VirtualDisplay")
                              || owner.equals("android/view/Display"))
                          && name.equals("<init>")
                          && desc.equals("()V");
                  MethodVisitor v =
                      super.visitMethod(
                          constructor ? Opcodes.ACC_PUBLIC : access, name, desc, sig, errors);
                  if (owner.endsWith("CustomContext")
                      && name.equals("getSystemService")
                      && desc.equals("(Ljava/lang/String;)Ljava/lang/Object;")) {
                    return new MethodVisitor(Opcodes.ASM9, v) {
                      @Override
                      public void visitCode() {
                        super.visitCode();
                        Label next = new Label();
                        v.visitLdcInsn("display");
                        v.visitVarInsn(Opcodes.ALOAD, 1);
                        v.visitMethodInsn(
                            Opcodes.INVOKEVIRTUAL,
                            "java/lang/String",
                            "equals",
                            "(Ljava/lang/Object;)Z",
                            false);
                        v.visitJumpInsn(Opcodes.IFEQ, next);
                        create(v, "android/hardware/display/DisplayManager");
                        v.visitInsn(Opcodes.ARETURN);
                        v.visitLabel(next);
                        v.visitFrame(Opcodes.F_SAME, 0, null, 0, null);
                      }
                    };
                  }
                  if (owner.equals("android/webkit/WebView")
                      && name.equals("destroy")
                      && desc.equals("()V")) {
                    return new MethodVisitor(Opcodes.ASM9, v) {
                      @Override
                      public void visitCode() {
                        super.visitCode();
                        v.visitVarInsn(Opcodes.ALOAD, 0);
                        call(v, "detach", "(Landroid/view/View;)V");
                      }
                    };
                  }
                  boolean handled = constructor;
                  if (constructor) {
                    v.visitCode();
                    init(v, "java/lang/Object", "()V");
                    v.visitInsn(Opcodes.RETURN);
                  }
                  if (owner.equals("android/media/ImageReader")) {
                    if (name.equals("newInstance")
                        && desc.equals("(IIII)Landroid/media/ImageReader;")) {
                      handled = true;
                      v.visitCode();
                      create(v, owner);
                      v.visitInsn(Opcodes.ARETURN);
                    }
                    if (name.equals("getSurface")
                        || name.equals("acquireLatestImage")
                        || name.equals("acquireNextImage")) {
                      handled = true;
                      v.visitCode();
                      v.visitInsn(Opcodes.ACONST_NULL);
                      v.visitInsn(Opcodes.ARETURN);
                    }
                    if (name.equals("setOnImageAvailableListener") || name.equals("close")) {
                      handled = true;
                      v.visitCode();
                      v.visitInsn(Opcodes.RETURN);
                    }
                  }
                  if (owner.equals("android/hardware/display/DisplayManager")
                      && name.equals("createVirtualDisplay")
                      && desc.equals(
                          "(Ljava/lang/String;IIILandroid/view/Surface;I)Landroid/hardware/display/VirtualDisplay;")) {
                    handled = true;
                    v.visitCode();
                    create(v, "android/hardware/display/VirtualDisplay");
                    v.visitInsn(Opcodes.ARETURN);
                  }
                  if (owner.equals("android/hardware/display/VirtualDisplay")) {
                    if (name.equals("getDisplay")) {
                      handled = true;
                      v.visitCode();
                      create(v, "android/view/Display");
                      v.visitInsn(Opcodes.ARETURN);
                    }
                    if (name.equals("release")) {
                      handled = true;
                      v.visitCode();
                      v.visitInsn(Opcodes.RETURN);
                    }
                  }
                  if (owner.equals("android/app/Dialog")
                      && name.equals("<init>")
                      && desc.equals("(Landroid/content/Context;)V")) {
                    handled = true;
                    v.visitCode();
                    init(v, "java/lang/Object", "()V");
                    v.visitInsn(Opcodes.RETURN);
                  }
                  if (owner.equals("android/app/Presentation")) {
                    if (name.equals("<init>")
                        && desc.equals("(Landroid/content/Context;Landroid/view/Display;)V")) {
                      handled = true;
                      v.visitCode();
                      v.visitVarInsn(Opcodes.ALOAD, 0);
                      v.visitVarInsn(Opcodes.ALOAD, 1);
                      v.visitMethodInsn(
                          Opcodes.INVOKESPECIAL,
                          "android/app/Dialog",
                          "<init>",
                          "(Landroid/content/Context;)V",
                          false);
                      v.visitInsn(Opcodes.RETURN);
                    }
                    if (name.equals("show") && desc.equals("()V")) {
                      handled = true;
                      v.visitCode();
                      v.visitInsn(Opcodes.RETURN);
                    }
                  }
                  if (owner.equals("android/view/View")
                      && name.equals("getParent")
                      && desc.equals("()Landroid/view/ViewParent;")) {
                    handled = true;
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitFieldInsn(
                        Opcodes.GETFIELD, owner, "mParent", "Landroid/view/ViewParent;");
                    call(
                        v,
                        "parent",
                        "(Landroid/view/View;Landroid/view/ViewParent;)Landroid/view/ViewParent;");
                    v.visitInsn(Opcodes.ARETURN);
                  }
                  if (owner.equals("android/view/ViewGroup$LayoutParams")
                      && name.equals("<init>")
                      && desc.equals("(II)V")) {
                    handled = true;
                    v.visitCode();
                    init(v, "java/lang/Object", "()V");
                    for (int i = 1; i <= 2; i++) {
                      v.visitVarInsn(Opcodes.ALOAD, 0);
                      v.visitVarInsn(Opcodes.ILOAD, i);
                      v.visitFieldInsn(Opcodes.PUTFIELD, owner, i == 1 ? "width" : "height", "I");
                    }
                    v.visitInsn(Opcodes.RETURN);
                  }
                  if (!handled) return v;
                  v.visitMaxs(6, 20);
                  v.visitEnd();
                  return null;
                }

                @Override
                public void visitEnd() {
                  if (owner.equals("android/app/Presentation")) {
                    MethodVisitor v =
                        super.visitMethod(
                            Opcodes.ACC_PUBLIC,
                            "setContentView",
                            "(Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V",
                            null,
                            null);
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    v.visitVarInsn(Opcodes.ALOAD, 1);
                    v.visitVarInsn(Opcodes.ALOAD, 2);
                    call(
                        v,
                        "attach",
                        "(Landroid/app/Presentation;Landroid/view/View;Landroid/view/ViewGroup$LayoutParams;)V");
                    v.visitInsn(Opcodes.RETURN);
                    v.visitMaxs(3, 3);
                    v.visitEnd();
                    v = super.visitMethod(Opcodes.ACC_PUBLIC, "dismiss", "()V", null, null);
                    v.visitCode();
                    v.visitVarInsn(Opcodes.ALOAD, 0);
                    call(v, "dismiss", "(Landroid/app/Presentation;)V");
                    v.visitInsn(Opcodes.RETURN);
                    v.visitMaxs(1, 1);
                    v.visitEnd();
                  }
                  super.visitEnd();
                }
              },
              0);
      Files.createDirectories(file.getParent());
      Files.write(file, out.toByteArray());
    }
  }

  private static void call(MethodVisitor v, String name, String desc) {
    v.visitMethodInsn(Opcodes.INVOKESTATIC, "omnireader/compat/OffscreenHost", name, desc, false);
  }

  private static void create(MethodVisitor v, String cls) {
    v.visitTypeInsn(Opcodes.NEW, cls);
    v.visitInsn(Opcodes.DUP);
    v.visitMethodInsn(Opcodes.INVOKESPECIAL, cls, "<init>", "()V", false);
  }

  private static void init(MethodVisitor v, String cls, String desc) {
    v.visitVarInsn(Opcodes.ALOAD, 0);
    v.visitMethodInsn(Opcodes.INVOKESPECIAL, cls, "<init>", desc, false);
  }
}
