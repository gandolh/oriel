import { SignIn, useAccess } from "./features/access";
import { HealthStatus, useHealth } from "./features/health";
import { ThemeSwitch } from "./features/theme";

export function App() {
  const access = useAccess();
  if (access === "checking") return null;
  if (access === "signed-out" || access === "link-refused") return <SignIn refused={access === "link-refused"} />;
  return <Shell />;
}

function Shell() {
  const health = useHealth();
  return (
    <div className="mx-auto grid max-w-page gap-8 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src="/mark-32.png" alt="" width={64} height={64} className="size-16 pixelated" />
          <h1 translate="no" className="m-0 text-heading">
            Oriel
          </h1>
        </div>
        <ThemeSwitch />
      </header>
      <main className="rounded-card bg-surface p-6 shadow-card">
        <HealthStatus state={health} />
      </main>
    </div>
  );
}
