import { describe, expect, it } from "vite-plus/test";
import { applyCJKSpacing } from "../src/cjk-spacing.ts";

describe("applyCJKSpacing", () => {
  it("inserts spaces between touching CJK and Western characters", () => {
    expect(applyCJKSpacing("在GitHub上发布TinyKoe")).toBe("在 GitHub 上发布 TinyKoe");
    expect(applyCJKSpacing("第3章共12页")).toBe("第 3 章共 12 页");
    expect(applyCJKSpacing("これはSwiftのテスト")).toBe("これは Swift のテスト");
  });

  it("handles C++, C#, and percentage suffixes only after letters or digits", () => {
    expect(applyCJKSpacing("C++语言和C#开发")).toBe("C++ 语言和 C# 开发");
    expect(applyCJKSpacing("完成100%的任务")).toBe("完成 100% 的任务");
    expect(applyCJKSpacing("#话题#很好")).toBe("#话题#很好");
  });

  it("never pads punctuation, existing spaces, full-width chars, or Hangul", () => {
    expect(applyCJKSpacing("，GitHub")).toBe("，GitHub");
    expect(applyCJKSpacing("“Hi”你好")).toBe("“Hi”你好");
    expect(applyCJKSpacing("（macOS）版")).toBe("（macOS）版");
    expect(applyCJKSpacing("用`git`命令")).toBe("用`git`命令");
    expect(applyCJKSpacing("ＡＢＣ１２３测试")).toBe("ＡＢＣ１２３测试");
    expect(applyCJKSpacing("한글English")).toBe("한글English");
  });

  it("preserves combining marks and is idempotent", () => {
    expect(applyCJKSpacing("Cafe\u0301很好")).toBe("Cafe\u0301 很好");
    const once = applyCJKSpacing("在GitHub上发布v2.0版本");
    expect(applyCJKSpacing(once)).toBe(once);
  });
});
