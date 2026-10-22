import React, { useEffect, useRef, useState } from "react";
import { Text, useInput } from "ink";
import { stripVTControlCharacters } from "node:util";
import stringWidth from "string-width";

const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const split = (text: string) => Array.from(segmenter.segment(text), (part) => part.segment);

export function inputViewport(value: string, cursor: number, columns: number, masked = false) {
  const characters = split(value).map((character) => masked ? "*" : character.replace(/\r\n?|\n/g, "↵").replace(/\t/g, "  "));
  const limit = Math.max(1, columns - 2);
  let start = Math.min(cursor, characters.length);
  let width = stringWidth(characters[start] ?? " ");
  while (start > 0 && width + stringWidth(characters[start - 1]) <= limit) width += stringWidth(characters[--start]);
  let end = Math.min(cursor + 1, characters.length);
  while (end < characters.length && width + stringWidth(characters[end]) <= limit) width += stringWidth(characters[end++]);
  return { characters: characters.slice(start, end), cursor: cursor - start, leading: start > 0, trailing: end < characters.length };
}

export function TextInput({ value, onChange, onSubmit, active = true, masked = false, columns, placeholder }: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  active?: boolean;
  masked?: boolean;
  columns: number;
  placeholder: string;
}) {
  const [cursor, setCursor] = useState(() => split(value).length);
  const currentValue = useRef(value);
  const currentCursor = useRef(cursor);

  useEffect(() => {
    if (currentValue.current === value) return;
    currentValue.current = value;
    currentCursor.current = split(value).length;
    setCursor(currentCursor.current);
  }, [value]);

  useInput((input, key) => {
    if (key.upArrow || key.downArrow || key.pageUp || key.pageDown || key.tab || key.escape || key.meta) return;
    if (key.ctrl && !["a", "e", "u", "k", "w"].includes(input)) return;
    if (key.return) { onSubmit(currentValue.current); return; }

    const characters = split(currentValue.current);
    let offset = currentCursor.current;
    if (key.leftArrow) offset = Math.max(0, offset - 1);
    else if (key.rightArrow) offset = Math.min(characters.length, offset + 1);
    else if (key.home || (key.ctrl && input === "a")) offset = 0;
    else if (key.end || (key.ctrl && input === "e")) offset = characters.length;
    else if (key.ctrl && input === "u") { characters.splice(0, offset); offset = 0; }
    else if (key.ctrl && input === "k") characters.splice(offset);
    else if (key.ctrl && input === "w") {
      const end = offset;
      while (offset > 0 && /^\s+$/.test(characters[offset - 1])) offset--;
      while (offset > 0 && !/^\s+$/.test(characters[offset - 1])) offset--;
      characters.splice(offset, end - offset);
    } else if (key.delete) characters.splice(offset, 1);
    else if (key.backspace) {
      if (offset > 0) characters.splice(--offset, 1);
    } else if (input) {
      const inserted = split(stripVTControlCharacters(input).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ""));
      characters.splice(offset, 0, ...inserted);
      offset += inserted.length;
    }
    currentCursor.current = offset;
    setCursor(offset);
    const nextValue = characters.join("");
    if (nextValue !== currentValue.current) {
      currentValue.current = nextValue;
      onChange(nextValue);
    }
  }, { isActive: active });

  if (!value) {
    const [first, ...remaining] = split(placeholder);
    return <Text wrap="truncate-end"><Text inverse={active}>{first || " "}</Text><Text dimColor>{remaining.join("")}</Text></Text>;
  }
  const viewport = inputViewport(value, cursor, columns, masked);
  return (
    <Text wrap="truncate-end">
      {viewport.leading && <Text dimColor>‹</Text>}
      {viewport.characters.map((character, index) => <Text key={index} inverse={active && index === viewport.cursor}>{character}</Text>)}
      {active && viewport.cursor === viewport.characters.length && <Text inverse> </Text>}
      {viewport.trailing && <Text dimColor>›</Text>}
    </Text>
  );
}
