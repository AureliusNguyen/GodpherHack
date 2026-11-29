import React, { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "ink-testing-library";
import { TextInput } from "../../src/ui/TextInput.js";

afterEach(cleanup);

function Input({ submit, masked = false }: { submit: (value: string) => void; masked?: boolean }) {
  const [value, setValue] = useState("");
  return <TextInput value={value} onChange={setValue} onSubmit={submit} columns={24} placeholder="Ask a question" masked={masked} />;
}

describe("terminal input", () => {
  it("edits graphemes without corrupting Unicode and ignores application shortcuts", async () => {
    const submit = vi.fn();
    const view = render(<Input submit={submit} />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("Ask a question"));
    view.stdin.write("A😀B");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("A😀B"));
    view.stdin.write("\u001b[D");
    view.stdin.write("\u007f");
    view.stdin.write("\u001b[3~");
    view.stdin.write("\u000f");
    view.stdin.write("\r");
    await vi.waitFor(() => expect(submit).toHaveBeenCalledWith("A"));
  });

  it("keeps long multiline pastes on one display row without losing submitted content", async () => {
    const submit = vi.fn();
    const view = render(<Input submit={submit} />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("Ask a question"));
    const text = `${"long input ".repeat(500)}\nfinal line`;
    view.stdin.write(text);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("final line"));
    expect(view.lastFrame()!.split("\n")).toHaveLength(1);
    view.stdin.write("\r");
    await vi.waitFor(() => expect(submit).toHaveBeenCalledWith(text));
  });

  it("masks credentials in all rendered frames", async () => {
    const submit = vi.fn();
    const view = render(<Input submit={submit} masked />);
    await vi.waitFor(() => expect(view.lastFrame()).toContain("Ask a question"));
    view.stdin.write("private-api-key");
    await vi.waitFor(() => expect(view.lastFrame()).toContain("********"));
    expect(view.frames.join("\n")).not.toContain("private-api-key");
    view.stdin.write("\r");
    await vi.waitFor(() => expect(submit).toHaveBeenCalledWith("private-api-key"));
  });
});
