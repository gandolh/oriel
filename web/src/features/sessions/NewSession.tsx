import { SESSION_LABEL_MAX, type CreatedSession } from "@oriel/shared";
import { useRef, useState, type FormEvent } from "react";
import { Button } from "../../components/ui/Button";
import { TextField } from "../../components/ui/TextField";
import { createSession } from "../../lib/api";

function newKey(): string {
  return crypto.randomUUID();
}

/**
 * Makes a session with one shell. The request's key stays the same until a session is made, so trying again
 * after a lost answer doesn't make a second one.
 */
export function NewSession({ onCreated }: { onCreated: (session: CreatedSession) => void }) {
  const [label, setLabel] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef(newKey());

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    createSession(label.trim(), key.current).then(
      (session) => {
        key.current = newKey();
        setLabel("");
        setPending(false);
        onCreated(session);
      },
      (failure: unknown) => {
        setPending(false);
        setError(failure instanceof Error ? failure.message : String(failure));
      },
    );
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <TextField
        label="New session"
        placeholder="Label (optional)"
        value={label}
        maxLength={SESSION_LABEL_MAX}
        autoComplete="off"
        spellCheck={false}
        onValueChange={(value) => {
          setLabel(value);
          key.current = newKey();
        }}
      />
      <Button type="submit" disabled={pending} focusableWhenDisabled>
        {pending ? "Making it…" : "Make a session"}
      </Button>
      {error && (
        <p role="alert" className="m-0 text-small text-danger">
          {error}
        </p>
      )}
    </form>
  );
}
