import React, { memo } from "react";
import { Box, Static, Text } from "ink";
import { TextInput } from "./TextInput.js";
import Spinner from "ink-spinner";

export type TranscriptMessage =
  | { id: string; type: "user" | "assistant" | "system" | "error"; text: string }
  | { id: string; type: "tool"; name: string; output: string; isError: boolean; durationMs: number };

export function toolSummary(name: string, input: Record<string, unknown>): string {
  const detail = input.command ?? input.path ?? input.query ?? input.binaryPath;
  return typeof detail === "string" ? `${name}  ${detail.replace(/\s+/g, " ")}` : name;
}

export function previewOutput(output: string, maxLines = 5): string {
  const lines = output.trimEnd().split("\n");
  const preview = lines.slice(0, maxLines).map((line) => line.length > 240 ? `${line.slice(0, 237)}...` : line);
  if (lines.length > maxLines) preview.push(`… ${lines.length - maxLines} more lines · ctrl+o to inspect`);
  return preview.join("\n");
}

function InlineMarkdown({ text }: { text: string }) {
  const segments = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <Text wrap="wrap">
      {segments.map((segment, index) => (
        <Text key={index} bold={segment.startsWith("**")} color={segment.startsWith("`") ? "cyan" : undefined}>
          {segment.startsWith("**") ? segment.slice(2, -2) : segment.startsWith("`") ? segment.slice(1, -1) : segment}
        </Text>
      ))}
    </Text>
  );
}

const Message = memo(function Message({ message }: { message: TranscriptMessage }) {
  if (message.type === "tool") {
    return (
      <Box flexDirection="column" marginBottom={1} paddingX={1}>
        <Text color={message.isError ? "red" : "green"}>
          {message.isError ? "×" : "✓"} {message.name}<Text dimColor> · {message.durationMs}ms</Text>
        </Text>
        <Box paddingLeft={2}><Text dimColor={!message.isError} color={message.isError ? "red" : undefined} wrap="wrap">{previewOutput(message.output)}</Text></Box>
      </Box>
    );
  }

  if (message.type === "user") {
    return (
      <Box marginBottom={1} paddingX={1}>
        <Text color="cyan" bold>› </Text><Text wrap="wrap">{message.text}</Text>
      </Box>
    );
  }

  if (message.type === "system" || message.type === "error") {
    return <Box marginBottom={1} paddingX={1}><Text color={message.type === "error" ? "red" : undefined} dimColor={message.type === "system"} wrap="wrap">{message.text}</Text></Box>;
  }

  let inCode = false;
  return (
    <Box flexDirection="column" marginBottom={1} paddingX={1}>
      <Text bold color="cyan">GodpherHack</Text>
      {message.text.split("\n").map((line, index) => {
        if (line.startsWith("```")) {
          inCode = !inCode;
          return <Text key={index} dimColor>{inCode ? `┌ ${line.slice(3) || "code"}` : "└"}</Text>;
        }
        if (inCode) return <Text key={index} color="cyan" wrap="wrap">  {line || " "}</Text>;
        return <InlineMarkdown key={index} text={line.replace(/^#{1,6}\s+/, "")} />;
      })}
    </Box>
  );
});

export const Transcript = memo(function Transcript({ messages, workspace }: { messages: TranscriptMessage[]; workspace: string }) {
  return (
    <Static items={[{ id: "welcome", type: "header" as const }, ...messages]}>
      {(item) => item.type === "header" ? (
        <Box key={item.id} flexDirection="column" paddingX={1} marginY={1}>
          <Text bold>GodpherHack <Text dimColor>0.1.0</Text></Text>
          <Text dimColor>Security investigations · {workspace}</Text>
        </Box>
      ) : <Message key={item.id} message={item} />}
    </Static>
  );
});

export function ChoiceSelector({ title, options, selected, maxVisible }: { title: string; options: string[]; selected: number; maxVisible: number }) {
  const start = Math.max(0, Math.min(selected - Math.floor(maxVisible / 2), options.length - maxVisible));
  return (
    <Box flexDirection="column" paddingX={1}>
      <Text bold>{title}</Text>
      {options.slice(start, start + maxVisible).map((option, index) => {
        const active = index + start === selected;
        return <Text key={option} color={active ? "cyan" : undefined} bold={active} wrap="truncate-end">{active ? "› " : "  "}{option}</Text>;
      })}
      <Text dimColor wrap="truncate-end">↑↓ navigate · enter select · esc close{options.length > maxVisible ? ` · ${selected + 1}/${options.length}` : ""}</Text>
    </Box>
  );
}

export function Composer({ value, onChange, onSubmit, masked, active, width }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  masked: boolean;
  active: boolean;
  width: number;
}) {
  return (
    <Box borderStyle="round" borderColor={active ? "cyan" : "gray"} paddingX={1} width={width}>
      <Text color="cyan">› </Text>
      <Box flexGrow={1} minWidth={0}>
        <TextInput value={value} onChange={onChange} onSubmit={onSubmit} masked={masked} active={active} columns={Math.max(4, width - 8)} placeholder={masked ? "Paste an API key" : "Ask about a challenge or security task"} />
      </Box>
    </Box>
  );
}

export function Activity({ text, reducedMotion, cancellable }: { text: string; reducedMotion: boolean; cancellable: boolean }) {
  return (
    <Box paddingX={1} height={1}>
      <Text color="cyan">{reducedMotion ? "·" : <Spinner type="dots" />}</Text>
      <Text wrap="truncate-end"> {text}{cancellable && <Text dimColor> · esc stop</Text>}</Text>
    </Box>
  );
}
