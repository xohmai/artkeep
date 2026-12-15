import { useState, type FormEvent } from "react";
import { CircleAlert, LoaderCircle } from "lucide-react";
import { HANDLE_RE, PASSWORD_MIN_LENGTH } from "@artkeep/contract";
import { toast } from "sonner";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/field";
import { ApiError } from "@/api";
import { useAuthOptions, useLogin, useSignUp } from "@/api/queries";
import { LINKS } from "@/lib/links";
import { useDocumentTitle } from "@/lib/use-document-title";

export const brandButtonFocus = "outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

type Mode = "login" | "signup";

export function LoginPage({ next, onDone }: { next?: string; onDone: (href: string) => void }) {
  const login = useLogin();
  const signUp = useSignUp();
  const options = useAuthOptions().data;
  const needsSetup = options?.needsSetup === true;
  const publicSignup = options?.publicSignup === true;
  const [chosenMode, setChosenMode] = useState<Mode>("login");
  // 站点刚搭好、还没有账号时直接进入创建管理员账号，不能切回登录
  const mode: Mode = needsSetup ? "signup" : chosenMode;

  const [handle, setHandle] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);

  useDocumentTitle(needsSetup ? "创建管理员账号" : mode === "login" ? "登录到工件库" : "创建账号");

  const switchMode = (target: Mode) => {
    setChosenMode(target);
    setError(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!handle.trim() || !password) {
      setError("请输入用户名和密码");
      return;
    }
    setError(null);
    login.mutate(
      { handle: handle.trim(), password },
      {
        onSuccess: (user) => {
          toast.success(`欢迎回来，${user.name}`);
          onDone(next ?? "/");
        },
        onError: (cause: Error) => {
          setError(cause instanceof ApiError ? cause.message : "登录失败，请稍后再试");
        },
      },
    );
  };

  const submitSignUp = (event: FormEvent) => {
    event.preventDefault();
    const trimmedHandle = handle.trim().toLowerCase();
    if (!name.trim()) {
      setError("请输入姓名");
      return;
    }
    if (!HANDLE_RE.test(trimmedHandle)) {
      setError("用户名是 3 到 20 位小写字母、数字或连字符，以字母或数字开头");
      return;
    }
    if (password.length < PASSWORD_MIN_LENGTH) {
      setError(`密码至少 ${PASSWORD_MIN_LENGTH} 位`);
      return;
    }
    if (password !== confirm) {
      setError("两次输入的密码不一样");
      return;
    }
    setError(null);
    signUp.mutate(
      { name: name.trim(), handle: trimmedHandle, password },
      {
        onSuccess: (user) => {
          toast.success(needsSetup ? `管理员账号已建好，欢迎 ${user.name}` : `欢迎加入，${user.name}`);
          onDone(next ?? "/");
        },
        onError: (cause: Error) => {
          setError(cause instanceof ApiError ? cause.message : "注册没有成功，请稍后再试");
        },
      },
    );
  };

  const signingUp = mode === "signup";
  const pending = signingUp ? signUp.isPending : login.isPending;

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* 左侧：品牌与一句话 */}
      <aside className="relative hidden overflow-hidden border-r border-line lg:flex lg:flex-col lg:px-16 lg:py-12 xl:px-24">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(60% 50% at 22% 12%, rgba(224,161,78,.12), transparent 70%), radial-gradient(50% 45% at 85% 95%, rgba(224,161,78,.06), transparent 70%)",
          }}
        />
        <div className="relative mx-auto flex w-full max-w-[540px] flex-1 flex-col justify-between">
          <div>
            <Brand />
          </div>

          <div className="my-auto py-10">
            <p className="flex items-center gap-2.5 font-mono text-xs tracking-[0.16em] text-copper-text-dim">
              <span className="h-px w-6 bg-current opacity-70" aria-hidden="true" />
              团队共享工件库
            </p>
            <h1 className="mt-5 font-serif text-[44px] leading-[1.2] font-semibold tracking-[0.005em] text-foreground">
              agent 的产出，
              <br />
              一处可查阅的库。
            </h1>
            <p className="mt-5 max-w-md text-[15px] leading-7 text-fg-2">
              发布只需一条命令。任何格式都能在浏览器里直接看，链接发给同事即可，其他 agent 能按需读回来。
            </p>

            <div className="mt-10 w-full max-w-[520px] overflow-hidden keep-dark rounded-lg border border-line-2 bg-gradient-to-b from-ink-750 to-ink-850 shadow-[0_30px_80px_-30px_rgba(0,0,0,.9),inset_0_1px_0_rgba(255,255,255,.04)]">
              <div className="flex h-9 items-center gap-1.5 border-b border-line px-3.5">
                <span className="size-2.5 rounded-full bg-paper/15" />
                <span className="size-2.5 rounded-full bg-paper/15" />
                <span className="size-2.5 rounded-full bg-paper/15" />
                <span className="ml-auto font-mono text-[11.5px] text-fg-3">~/work/q4-report</span>
              </div>
              <div className="space-y-1 px-4 py-4 font-mono text-[13px] leading-7">
                <p>
                  <span className="text-copper-text-dim">$ </span>
                  <span>artkeep publish report.docx --title "Q4 经营分析"</span>
                </p>
                <p className="flex items-center gap-2 text-fg-2">
                  <span className="grid size-4 shrink-0 place-items-center rounded-full bg-copper-wash text-[10px] leading-none text-copper-text">✓</span>
                  已发布 <b className="font-semibold text-foreground">v1</b> · 3 个文件
                </p>
                <p className="text-fg-2">
                  <span className="text-fg-4">→ </span>
                  <span className="text-copper-text">{typeof window !== "undefined" ? `${window.location.origin}/a/k3f9x2` : "/a/k3f9x2"}</span>
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs text-fg-4">
            <span>支持网页、CLI 与 MCP 发布 · 在线预览与版本协作</span>
            <div className="flex items-center gap-3">
              <a
                href={LINKS.website}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                官网
              </a>
              <a
                href={LINKS.repo}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                GitHub
              </a>
            </div>
          </div>
        </div>
      </aside>

      {/* 右侧：登录或注册表单 */}
      <main className="flex flex-col px-8 py-10 sm:px-12 lg:px-16 lg:py-12 xl:px-24">
        <div className="flex items-center justify-between gap-3">
          <Brand className="lg:hidden" />
          <ThemeToggle className="ml-auto" />
        </div>
        <div className="m-auto w-full max-w-[380px] animate-rise-in">
          <h2 className="font-serif text-[28px] leading-tight font-semibold text-foreground">
            {needsSetup ? "创建管理员账号" : signingUp ? "创建账号" : "登录到工件库"}
          </h2>
          <p className="mt-2 text-[13px] leading-6 text-fg-3">
            {needsSetup
              ? "这是这个站点上的第一个账号，建好后会成为管理员，公开注册会自动关闭。"
              : signingUp
                ? "注册后即可浏览、上传和评论团队工件。"
                : "用管理员分配的账号登录。CLI 和 MCP 也用这个身份授权。"}
          </p>

          <form key={mode} onSubmit={signingUp ? submitSignUp : submit} noValidate className="mt-8 grid gap-5">
            {error && (
              <p
                role="alert"
                className="flex items-start gap-2.5 rounded-md border border-danger/30 bg-danger/10 px-3 py-2.5 text-[13px] leading-5 text-danger"
              >
                <CircleAlert className="mt-px size-4 shrink-0" aria-hidden="true" />
                {error}
              </p>
            )}
            {signingUp && (
              <Field label="姓名" htmlFor="signup-name" required>
                <Input
                  id="signup-name"
                  autoComplete="name"
                  autoFocus
                  placeholder="同事看到的名字"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={Boolean(error) || undefined}
                />
              </Field>
            )}
            <Field
              label="用户名"
              htmlFor="login-handle"
              required
              hint={signingUp ? "3 到 20 位小写字母、数字或连字符，创建后不能改" : undefined}
            >
              <Input
                id="login-handle"
                autoComplete="username"
                autoFocus={!signingUp}
                placeholder={signingUp ? "用来登录，例如 linxiao" : "管理员分配的用户名"}
                className={signingUp ? "font-mono" : undefined}
                value={handle}
                onChange={(event) => setHandle(event.target.value)}
                aria-invalid={Boolean(error) || undefined}
              />
            </Field>
            <Field label="密码" htmlFor="login-password" required hint={signingUp ? `至少 ${PASSWORD_MIN_LENGTH} 位` : undefined}>
              <Input
                id="login-password"
                type="password"
                autoComplete={signingUp ? "new-password" : "current-password"}
                placeholder={signingUp ? "设置密码" : "输入密码"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                aria-invalid={Boolean(error) || undefined}
              />
            </Field>
            {signingUp && (
              <Field label="确认密码" htmlFor="signup-confirm" required>
                <Input
                  id="signup-confirm"
                  type="password"
                  autoComplete="new-password"
                  placeholder="再输入一次"
                  value={confirm}
                  onChange={(event) => setConfirm(event.target.value)}
                  aria-invalid={Boolean(error) || undefined}
                />
              </Field>
            )}
            <Button type="submit" size="lg" className="mt-1 w-full" disabled={pending}>
              {pending && <LoaderCircle className="animate-spin" aria-hidden="true" />}
              {pending ? (signingUp ? "正在创建…" : "登录中…") : needsSetup ? "创建并进入" : signingUp ? "注册并进入" : "登录"}
            </Button>
          </form>

          {!needsSetup && publicSignup && (
            <p className="mt-5 text-center text-[13px] text-fg-3">
              {signingUp ? "已经有账号？" : "还没有账号？"}
              <button
                type="button"
                onClick={() => switchMode(signingUp ? "login" : "signup")}
                className="ml-1 rounded text-copper-text outline-none hover:text-copper-text-bright focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                {signingUp ? "去登录" : "注册一个"}
              </button>
            </p>
          )}
        </div>
        <div className="mt-8 flex items-center justify-center gap-4 text-xs text-fg-4 lg:hidden">
          <a
            href={LINKS.website}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            官网
          </a>
          <span aria-hidden="true">·</span>
          <a
            href={LINKS.repo}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded outline-none transition-colors hover:text-fg-2 focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            GitHub
          </a>
        </div>
      </main>
    </div>
  );
}
