import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from "react";
import { Button } from "../../components/ui/Button";
import { TextArea } from "../../components/ui/TextArea";
import { refusal } from "../../lib/limits";
import { HistoryWalk, onFirstLine, onLastLine, remember } from "./history";
import { boxKeyAction } from "./keys";

/** The terminal the box writes to: the open session's focused block. */
export interface MessageTarget {
  /** One paste of the text, then Enter. False when the terminal isn't connected, and then nothing went. */
  submit(text: string): boolean;
  focus(): void;
  alternate(): boolean;
  onAlternateChange(listener: (alternate: boolean) => void): () => void;
}

export interface MessageBoxProps {
  sessionId: string;
  /** Null until the terminal is set up. */
  target: MessageTarget | null;
  /** Whether a program in the block reports its status, as Claude Code does. Until the status feed reaches the page, none has. */
  statusReported?: boolean;
}

const PLACEHOLDER = "A command, or a message for Claude. Enter sends, Shift+Enter adds a line.";
const FULL_SCREEN = "The program on the full screen takes keys directly: type in the terminal.";
const OFFLINE = "Not sent: the terminal isn't connected.";

const noSubscription = () => undefined;

/** The textarea's height follows its text, from one line up to the six its maximum height allows, then it scrolls. */
function fitHeight(field: HTMLTextAreaElement | null): void {
  if (!field) return;
  field.style.height = "auto";
  const style = getComputedStyle(field);
  const borders = (Number.parseFloat(style.borderTopWidth) || 0) + (Number.parseFloat(style.borderBottomWidth) || 0);
  field.style.height = `${field.scrollHeight + borders}px`;
}

/**
 * A box under the terminal to write a command or a message in, sent to the terminal in one go. It is disabled while a
 * full-screen program that reports no status has the block, since such a program reads keys, not lines.
 */
export function MessageBox({ sessionId, target, statusReported = false }: MessageBoxProps) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const walk = useMemo(() => new HistoryWalk(sessionId), [sessionId]);

  const subscribe = useCallback(
    (onChange: () => void) => target?.onAlternateChange(onChange) ?? noSubscription,
    [target],
  );
  const alternate = useSyncExternalStore(subscribe, () => target?.alternate() ?? false);
  const disabled = alternate && !statusReported;

  // A full-screen program started from the box would find the keys nowhere: they go to the terminal with it.
  const followProgram = useEffectEvent((nowAlternate: boolean) => {
    if (nowAlternate && !statusReported && document.activeElement === fieldRef.current) target?.focus();
  });
  useEffect(() => target?.onAlternateChange(followProgram), [target]);

  useLayoutEffect(() => fitHeight(fieldRef.current), [text]);

  const change = (value: string) => {
    setText(value);
    setNote(null);
    walk.restart();
  };

  const send = () => {
    if (text === "") return;
    const refused = refusal(text);
    if (refused !== null) {
      setNote(refused);
      return;
    }
    if (!target?.submit(text)) {
      setNote(OFFLINE);
      return;
    }
    remember(sessionId, text);
    walk.restart();
    setText("");
    setNote(null);
  };

  const step = (next: string | null): boolean => {
    if (next === null) return false;
    setText(next);
    setNote(null);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const field = event.currentTarget;
    const { selectionStart: start, selectionEnd: end } = field;
    const action = boxKeyAction(
      {
        key: event.key,
        shiftKey: event.shiftKey,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        isComposing: event.nativeEvent.isComposing,
        keyCode: event.keyCode,
      },
      { onFirstLine: onFirstLine(field.value, start, end), onLastLine: onLastLine(field.value, start, end) },
    );
    switch (action) {
      case "send":
        event.preventDefault();
        send();
        return;
      case "hold":
        event.preventDefault();
        return;
      case "older":
        if (step(walk.older(text))) event.preventDefault();
        return;
      case "newer":
        if (step(walk.newer())) event.preventDefault();
        return;
      case "terminal":
        event.preventDefault();
        target?.focus();
        return;
      case null:
        return;
    }
  };

  // An agent neither reads nor fills the box: it types into a terminal, and can hold a password typed for sudo.
  return (
    <div data-agent-hidden className="flex shrink-0 items-start gap-2">
      <TextArea
        ref={fieldRef}
        label="Message to the terminal"
        value={text}
        onValueChange={change}
        onKeyDown={onKeyDown}
        disabled={disabled}
        rows={1}
        placeholder={PLACEHOLDER}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        description={disabled ? FULL_SCREEN : note}
      />
      <Button
        disabled={disabled}
        onClick={() => {
          send();
          fieldRef.current?.focus();
        }}
      >
        Send
      </Button>
    </div>
  );
}
