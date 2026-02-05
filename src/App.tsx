import { useEffect, useMemo, useState } from "react";
import type { StatusResponse } from "./types";

const formatTime = (value: string) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("ko-KR", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(date);
};

const formatUptime = (seconds: number) => {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days}일 ${hours}시간`;
  if (hours > 0) return `${hours}시간 ${minutes}분`;
  return `${minutes}분`;
};

const mapTelegramVerifyError = (detail: string) => {
  if (!detail) return "";
  if (detail === "invalid_nonce") return "유효하지 않거나 이미 사용된 nonce입니다.";
  if (detail === "expired_nonce") return "nonce 유효시간(5분)이 지났습니다. 다시 생성해주세요.";
  if (detail === "max_attempts_reached") return "인증 실패 횟수(5회)를 초과했습니다. nonce를 다시 생성해주세요.";
  if (detail === "login_required") return "로그인이 필요합니다.";
  if (detail === "not_registered") return "허브에 등록되지 않은 사용자입니다.";
  return detail;
};

const readErrorDetail = async (response: Response) => {
  try {
    const data = (await response.json()) as { detail?: string };
    return mapTelegramVerifyError(data.detail ?? "");
  } catch {
    return "";
  }
};

const isIsoDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

const emptyStatus: StatusResponse = {
  ok: false,
  server_time: "",
  uptime_seconds: 0,
  users: { registered: 0 },
  jobs: { queued: 0, processing: 0, done: 0, recent: [] },
  naver: { linked_accounts: 0 },
  latest_posts: []
};

export const getNaverLoginUrl = (forceAccountSelect = false): string =>
  forceAccountSelect ? "/auth/naver/login?auth_type=reprompt" : "/auth/naver/login";

export default function App() {
  const [activeView, setActiveView] = useState<"overview" | "activity" | "naver" | "profile">("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [status, setStatus] = useState<StatusResponse>(emptyStatus);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [naverUserId, setNaverUserId] = useState("");
  const [authChecked, setAuthChecked] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [naverMessage, setNaverMessage] = useState("");
  const [naverError, setNaverError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [authorizeUrl, setAuthorizeUrl] = useState<string | null>(null);
  const [selectedPost, setSelectedPost] = useState<{
    post_id: string;
    user_id: string;
    title: string;
    content: string;
    created_at: string;
  } | null>(null);
  const [postLoading, setPostLoading] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSubmitting, setProfileSubmitting] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileMessage, setProfileMessage] = useState("");
  const [profile, setProfile] = useState<{ user_id: string; telegram_id: string | null } | null>(null);
  const [telegramChallenge, setTelegramChallenge] = useState<{
    nonce: string;
    start_command: string;
    expires_in: number;
  } | null>(null);
  const [gitRepoInput, setGitRepoInput] = useState("");
  const [gitRepoPaths, setGitRepoPaths] = useState<string[]>([]);
  const [gitAuthorQuery, setGitAuthorQuery] = useState("");
  const [gitSinceDate, setGitSinceDate] = useState("");
  const [gitUntilDate, setGitUntilDate] = useState("");
  const [gitMaxCommits, setGitMaxCommits] = useState("80");
  const [gitSubmitting, setGitSubmitting] = useState(false);
  const [gitError, setGitError] = useState<string | null>(null);
  const [gitMessage, setGitMessage] = useState("");

  useEffect(() => {
    let active = true;

    const loadAuth = async () => {
      try {
        const hash = window.location.hash.replace(/^#/, "");
        if (hash.includes("access_token=")) {
          const params = new URLSearchParams(hash);
          const token = params.get("access_token") ?? "";
          const expiresIn = Number(params.get("expires_in") ?? "0");
          if (token) {
            window.localStorage.setItem("hub_access_token", token);
            if (expiresIn > 0) {
              window.localStorage.setItem(
                "hub_token_expires_at",
                String(Date.now() + expiresIn * 1000)
              );
            }
          }
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
        }
        const expiresAt = Number(window.localStorage.getItem("hub_token_expires_at") ?? "0");
        if (expiresAt && Date.now() > expiresAt) {
          window.localStorage.removeItem("hub_access_token");
          window.localStorage.removeItem("hub_token_expires_at");
        }
        const token = window.localStorage.getItem("hub_access_token") ?? "";
        const response = await fetch("/auth/status", {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!response.ok) {
          throw new Error(`API 오류: ${response.status}`);
        }
        const data = (await response.json()) as { ok: boolean; user_id?: string };
        if (active) {
          setIsLoggedIn(Boolean(data.ok));
          if (data.ok && data.user_id) {
            setNaverUserId(data.user_id);
          }
        }
      } catch (err) {
        if (active) {
          setLoginError(err instanceof Error ? err.message : "로그인 상태 확인 실패");
        }
      } finally {
        if (active) setAuthChecked(true);
      }
    };

    loadAuth();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const token = window.localStorage.getItem("hub_access_token") ?? "";
        const response = await fetch("/api/status", {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!response.ok) {
          throw new Error(`API 오류: ${response.status}`);
        }
        const data = (await response.json()) as StatusResponse;
        if (active) {
          setStatus(data);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "알 수 없는 오류");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    load();
    const timer = window.setInterval(load, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn) return;
    let active = true;

    const loadProfile = async () => {
      setProfileLoading(true);
      setProfileError(null);
      try {
        const token = window.localStorage.getItem("hub_access_token") ?? "";
        const response = await fetch("/profile", {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : undefined
        });
        if (!response.ok) {
          throw new Error(`API 오류: ${response.status}`);
        }
        const data = (await response.json()) as {
          ok: boolean;
          profile?: { user_id: string; telegram_id?: string | null };
        };
        if (!data.profile) {
          throw new Error("프로필 정보를 찾지 못했습니다.");
        }
        if (active) {
          setProfile({
            user_id: data.profile.user_id,
            telegram_id: data.profile.telegram_id ?? null
          });
        }
      } catch (err) {
        if (active) {
          setProfileError(err instanceof Error ? err.message : "프로필 조회 실패");
        }
      } finally {
        if (active) setProfileLoading(false);
      }
    };

    loadProfile();
    return () => {
      active = false;
    };
  }, [isLoggedIn]);

  const serverTime = useMemo(() => formatTime(status.server_time), [status.server_time]);

  const headers = useMemo(() => {
    const base: Record<string, string> = { "Content-Type": "application/json" };
    const token = window.localStorage.getItem("hub_access_token") ?? "";
    if (token) {
      base.Authorization = `Bearer ${token}`;
      return base;
    }
    if (apiKey.trim()) {
      base["X-API-KEY"] = apiKey.trim();
    }
    return base;
  }, [apiKey]);

  const handleNaverSet = async () => {
    if (!naverUserId.trim()) {
      setNaverError("user_id를 입력해주세요.");
      return;
    }
    setIsSubmitting(true);
    setNaverError(null);
    setNaverMessage("");
    try {
      const payload = {
        user_id: naverUserId.trim()
      };
      const response = await fetch("/naver/set", {
        method: "POST",
        headers,
        body: JSON.stringify(payload)
      });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      const data = (await response.json()) as { ok: boolean; redirect_uri?: string };
      if (data.redirect_uri) {
        setNaverMessage(`등록 완료. Redirect URI: ${data.redirect_uri}`);
      } else {
        setNaverMessage("등록 완료.");
      }
    } catch (err) {
      setNaverError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNaverLink = async () => {
    if (!naverUserId.trim()) {
      setNaverError("user_id를 입력해주세요.");
      return;
    }
    setIsSubmitting(true);
    setNaverError(null);
    setNaverMessage("");
    try {
      const response = await fetch(`/naver/link?user_id=${encodeURIComponent(naverUserId.trim())}`, {
        headers
      });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      const data = (await response.json()) as { ok: boolean; authorize_url?: string };
      if (!data.authorize_url) {
        throw new Error("인증 URL을 받지 못했습니다.");
      }
      setAuthorizeUrl(data.authorize_url);
      setNaverMessage("인증 URL을 받았습니다. 아래 버튼으로 네이버 인증을 진행하세요.");
    } catch (err) {
      setNaverError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleNaverPublish = async () => {
    if (!naverUserId.trim()) {
      setNaverError("user_id를 입력해주세요.");
      return;
    }
    setIsSubmitting(true);
    setNaverError(null);
    setNaverMessage("");
    try {
      const response = await fetch("/naver/publish", {
        method: "POST",
        headers,
        body: JSON.stringify({ user_id: naverUserId.trim() })
      });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      setNaverMessage("게시 요청이 완료되었습니다.");
    } catch (err) {
      setNaverError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePublishPost = async (postId: string, userId: string) => {
    const resolvedUserId = naverUserId.trim() || userId;
    if (!resolvedUserId) {
      setNaverError("user_id를 입력해주세요.");
      return;
    }
    setIsSubmitting(true);
    setNaverError(null);
    setNaverMessage("");
    try {
      const response = await fetch("/naver/publish", {
        method: "POST",
        headers,
        body: JSON.stringify({ user_id: resolvedUserId, post_id: postId })
      });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      setNaverMessage("선택한 글 게시 요청이 완료되었습니다.");
    } catch (err) {
      setNaverError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePostDetail = async (postId: string) => {
    setDetailOpen(true);
    setPostLoading(true);
    setPostError(null);
    try {
      const response = await fetch(`/posts/${encodeURIComponent(postId)}`, { headers });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      const data = (await response.json()) as {
        ok: boolean;
        post?: { post_id: string; user_id: string; title: string; content: string; created_at: number };
      };
      if (!data.post) {
        throw new Error("게시물 정보를 찾지 못했습니다.");
      }
      setSelectedPost({
        post_id: data.post.post_id,
        user_id: data.post.user_id,
        title: data.post.title,
        content: data.post.content,
        created_at: new Date(data.post.created_at * 1000).toISOString()
      });
    } catch (err) {
      setPostError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setPostLoading(false);
    }
  };

  const handleLogin = (forceAccountSelect = false) => {
    setLoginError(null);
    const loginUrl = getNaverLoginUrl(forceAccountSelect);
    window.location.assign(loginUrl);
  };

  const handleLogout = async () => {
    try {
      await fetch("/auth/logout", { method: "POST" });
    } finally {
      window.localStorage.removeItem("hub_access_token");
      window.localStorage.removeItem("hub_token_expires_at");
      setIsLoggedIn(false);
      setAuthChecked(true);
      setProfile(null);
      setTelegramChallenge(null);
    }
  };

  const handleProfileRefresh = async () => {
    setProfileLoading(true);
    setProfileError(null);
    setProfileMessage("");
    try {
      const token = window.localStorage.getItem("hub_access_token") ?? "";
      const response = await fetch("/profile", {
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      if (!response.ok) {
        throw new Error(`API 오류: ${response.status}`);
      }
      const data = (await response.json()) as {
        ok: boolean;
        profile?: { user_id: string; telegram_id?: string | null };
      };
      if (!data.profile) {
        throw new Error("프로필 정보를 찾지 못했습니다.");
      }
      setProfile({
        user_id: data.profile.user_id,
        telegram_id: data.profile.telegram_id ?? null
      });
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "프로필 조회 실패");
    } finally {
      setProfileLoading(false);
    }
  };

  const handleTelegramChallenge = async () => {
    setProfileSubmitting(true);
    setProfileError(null);
    setProfileMessage("");
    setTelegramChallenge(null);
    try {
      const token = window.localStorage.getItem("hub_access_token") ?? "";
      const response = await fetch("/profile/telegram/challenge", {
        method: "POST",
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
      if (!response.ok) {
        const detail = await readErrorDetail(response);
        throw new Error(detail ? `API 오류: ${response.status} (${detail})` : `API 오류: ${response.status}`);
      }
      const data = (await response.json()) as {
        ok: boolean;
        nonce?: string;
        start_command?: string;
        expires_in?: number;
      };
      if (!data.nonce || !data.start_command || !data.expires_in) {
        throw new Error("챌린지 생성 결과를 받지 못했습니다.");
      }
      setTelegramChallenge({
        nonce: data.nonce,
        start_command: data.start_command,
        expires_in: data.expires_in
      });
      setProfileMessage("챌린지가 생성되었습니다. 텔레그램 봇에서 start_command를 전송한 뒤 인증 완료 버튼을 눌러 확인하세요.");
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "텔레그램 인증 챌린지 생성 실패");
    } finally {
      setProfileSubmitting(false);
    }
  };

  const handleGitRetrospectiveJob = async () => {
    const resolvedUserId = (naverUserId || profile?.user_id || "").trim();
    const currentInput = gitRepoInput.trim();
    const repoPaths = Array.from(new Set([...(gitRepoPaths ?? []), ...(currentInput ? [currentInput] : [])]));
    const authorQuery = gitAuthorQuery.trim();
    const since = gitSinceDate.trim();
    const until = gitUntilDate.trim();
    const maxCommits = Number(gitMaxCommits.trim() || "0");

    if (!resolvedUserId) {
      setGitError("user_id를 찾지 못했습니다. 로그인 상태를 확인해주세요.");
      return;
    }
    if (repoPaths.length === 0) {
      setGitError("분석할 git 저장소 경로를 1개 이상 입력해주세요.");
      return;
    }
    if (!authorQuery) {
      setGitError("author_query(이메일 또는 이름)를 입력해주세요.");
      return;
    }
    if (since && !isIsoDate(since)) {
      setGitError("since 날짜 형식은 YYYY-MM-DD 이어야 합니다.");
      return;
    }
    if (until && !isIsoDate(until)) {
      setGitError("until 날짜 형식은 YYYY-MM-DD 이어야 합니다.");
      return;
    }
    if (since && until && since > until) {
      setGitError("since 날짜는 until 날짜보다 늦을 수 없습니다.");
      return;
    }
    if (!Number.isInteger(maxCommits) || maxCommits <= 0 || maxCommits > 5000) {
      setGitError("max_commits는 1~5000 사이의 정수여야 합니다.");
      return;
    }

    setGitSubmitting(true);
    setGitError(null);
    setGitMessage("");
    try {
      const jobIds: string[] = [];
      for (const repoPath of repoPaths) {
        const response = await fetch("/jobs", {
          method: "POST",
          headers,
          body: JSON.stringify({
            user_id: resolvedUserId,
            payload: {
              task: "git_author_post",
              repo_path: repoPath,
              author_query: authorQuery,
              since,
              until,
              max_commits: maxCommits
            }
          })
        });
        if (!response.ok) {
          const detail = await readErrorDetail(response);
          throw new Error(detail ? `API 오류: ${response.status} (${detail})` : `API 오류: ${response.status}`);
        }
        const data = (await response.json()) as { ok: boolean; job_id?: string };
        if (!data.ok || !data.job_id) {
          throw new Error("작업 등록 응답에 job_id가 없습니다.");
        }
        jobIds.push(data.job_id);
      }
      setGitRepoInput("");
      setGitRepoPaths(repoPaths);
      setGitMessage(
        `작업 ${repoPaths.length}건이 저장되었습니다. job_id=${jobIds.join(", ")}. sns-maker 워커가 /jobs/next 폴링으로 처리 후 결과를 Hub 게시물에 저장합니다.`
      );
    } catch (err) {
      setGitError(err instanceof Error ? err.message : "일일 회고 작업 등록 실패");
    } finally {
      setGitSubmitting(false);
    }
  };

  const addGitRepoPath = () => {
    const value = gitRepoInput.trim();
    if (!value) return;
    setGitRepoPaths((prev) => (prev.includes(value) ? prev : [...prev, value]));
    setGitRepoInput("");
  };

  const removeGitRepoPath = (path: string) => {
    setGitRepoPaths((prev) => prev.filter((item) => item !== path));
  };

  const moveView = (view: "overview" | "activity" | "naver" | "profile") => {
    setActiveView(view);
    setMenuOpen(false);
  };

  if (!authChecked) {
    return (
      <div className="page login">
        <header className="hero">
          <div>
            <p className="eyebrow">SNS Maker Hub</p>
            <h1>로그인 상태 확인 중</h1>
            <p className="subtext">잠시만 기다려 주세요.</p>
          </div>
        </header>
      </div>
    );
  }

  if (!isLoggedIn) {
    return (
      <div className="page login">
        <header className="hero">
          <div>
            <p className="eyebrow">SNS Maker Hub</p>
            <h1>네이버 로그인</h1>
            <p className="subtext">대시보드를 사용하려면 네이버 로그인으로 인증이 필요합니다.</p>
          </div>
          <div className="hero-panel login-panel">
            <p className="label">로그인</p>
            <p className="muted">네이버 로그인으로 이동합니다.</p>
            {loginError && <p className="form-error">{loginError}</p>}
            <div className="action-row">
              <button type="button" onClick={() => handleLogin(false)}>
                네이버로 로그인
              </button>
              <button type="button" className="ghost small" onClick={() => handleLogin(true)}>
                다른 계정으로 로그인
              </button>
            </div>
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="top-nav">
        <button type="button" className="ghost small nav-btn" onClick={() => setMenuOpen((prev) => !prev)}>
          메뉴
        </button>
        <p className="top-nav-title">SNS Maker Hub</p>
        <button type="button" className="ghost small nav-btn" onClick={() => window.location.reload()}>
          새로고침
        </button>
      </div>

      {menuOpen && (
        <div className="drawer-backdrop" onClick={() => setMenuOpen(false)}>
          <aside className="drawer" onClick={(event) => event.stopPropagation()}>
            <p className="label">이동</p>
            <div className="drawer-list">
              <button type="button" className="ghost nav-btn" onClick={() => moveView("overview")}>
                개요
              </button>
              <button type="button" className="ghost nav-btn" onClick={() => moveView("activity")}>
                작업/게시물
              </button>
              <button type="button" className="ghost nav-btn" onClick={() => moveView("naver")}>
                네이버 연동
              </button>
              <button type="button" className="ghost nav-btn" onClick={() => moveView("profile")}>
                프로필/텔레그램
              </button>
            </div>
          </aside>
        </div>
      )}

      <header className="hero">
        <div>
          <p className="eyebrow">SNS Maker Hub</p>
          <h1>
            {activeView === "overview" && "작업 큐와 게시 흐름을 한 눈에"}
            {activeView === "activity" && "최근 작업과 게시물을 빠르게 확인"}
            {activeView === "naver" && "네이버 인증과 게시 제어"}
            {activeView === "profile" && "프로필과 텔레그램 인증"}
          </h1>
          <p className="subtext">
            햄버거 메뉴 또는 하단 버튼으로 화면을 전환해 필요한 영역만 집중해서 볼 수 있습니다.
          </p>
        </div>
        <div className="hero-panel">
          <div>
            <span className="label">서버 시간</span>
            <strong>{serverTime || "-"}</strong>
          </div>
          <div>
            <span className="label">업타임</span>
            <strong>{formatUptime(status.uptime_seconds)}</strong>
          </div>
          <div>
            <span className="label">상태</span>
            <strong className={status.ok ? "ok" : "bad"}>
              {status.ok ? "정상" : "점검 필요"}
            </strong>
          </div>
          <button type="button" className="ghost small" onClick={handleLogout}>
            로그아웃
          </button>
        </div>
      </header>

      {error && (
        <section className="alert">
          <div>
            <h2>대시보드를 불러오지 못했습니다</h2>
            <p>{error}</p>
          </div>
          <button type="button" onClick={() => window.location.reload()}>
            다시 시도
          </button>
        </section>
      )}

      {activeView === "overview" && (
        <section className="grid">
          <article className="card">
            <h3>대기 작업</h3>
            <p className="metric">{status.jobs.queued}</p>
            <p className="caption">큐에 남아 있는 작업</p>
          </article>
          <article className="card">
            <h3>처리 중</h3>
            <p className="metric">{status.jobs.processing}</p>
            <p className="caption">현재 진행 중인 작업</p>
          </article>
          <article className="card">
            <h3>완료됨</h3>
            <p className="metric">{status.jobs.done}</p>
            <p className="caption">완료된 작업 누계</p>
          </article>
          <article className="card">
            <h3>등록 사용자</h3>
            <p className="metric">{status.users.registered}</p>
            <p className="caption">허브 등록된 사용자</p>
          </article>
        </section>
      )}

      {activeView === "activity" && (
        <>
          <section className="panel naver">
            <div className="panel-head">
              <h2>일일 회고(깃 분석) 작업 등록</h2>
              <span className="badge">/jobs</span>
            </div>
            <p className="muted">
              날짜 범위와 저장소 정보를 저장하면, sns-maker 워커가 Hub의 작업 큐를 폴링해 글을 생성하고 결과를 Hub 게시물로 저장합니다.
            </p>
            <div className="form-grid">
              <label>
                <span>user_id</span>
                <input
                  value={(naverUserId || profile?.user_id || "").trim()}
                  readOnly
                  className="readonly"
                />
              </label>
              <label>
                <span>author_query (이메일/이름)</span>
                <input
                  value={gitAuthorQuery}
                  onChange={(event) => setGitAuthorQuery(event.target.value)}
                  placeholder="예: tacdo12@naver.com"
                />
              </label>
              <label className="wide">
                <span>repo_path (여러 개 가능)</span>
                <input
                  value={gitRepoInput}
                  onChange={(event) => setGitRepoInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === ",") {
                      event.preventDefault();
                      addGitRepoPath();
                    }
                  }}
                  placeholder="예: D:\\workspace\\my-repo"
                />
                <div className="action-row">
                  <button type="button" className="ghost small" onClick={addGitRepoPath} disabled={gitSubmitting}>
                    경로 추가
                  </button>
                </div>
                <div className="tag-list">
                  {gitRepoPaths.map((path) => (
                    <button
                      key={path}
                      type="button"
                      className="tag-chip"
                      onClick={() => removeGitRepoPath(path)}
                      disabled={gitSubmitting}
                    >
                      {path} x
                    </button>
                  ))}
                </div>
              </label>
              <label>
                <span>since (YYYY-MM-DD)</span>
                <input
                  value={gitSinceDate}
                  onChange={(event) => setGitSinceDate(event.target.value)}
                  placeholder="예: 2026-02-01"
                />
              </label>
              <label>
                <span>until (YYYY-MM-DD)</span>
                <input
                  value={gitUntilDate}
                  onChange={(event) => setGitUntilDate(event.target.value)}
                  placeholder="예: 2026-02-05"
                />
              </label>
              <label>
                <span>max_commits</span>
                <input
                  value={gitMaxCommits}
                  onChange={(event) => setGitMaxCommits(event.target.value)}
                  placeholder="80"
                />
              </label>
            </div>
            {gitError && <p className="form-error">{gitError}</p>}
            {gitMessage && <p className="form-success">{gitMessage}</p>}
            <div className="action-row">
              <button type="button" onClick={handleGitRetrospectiveJob} disabled={gitSubmitting}>
                일일 회고 작업 저장
              </button>
            </div>
          </section>
          <section className="split">
            <article className="panel">
              <div className="panel-head">
                <h2>최근 작업</h2>
                <span className="badge">{status.jobs.recent.length}건</span>
              </div>
              {loading ? (
                <p className="muted">데이터를 불러오는 중…</p>
              ) : status.jobs.recent.length === 0 ? (
                <p className="muted">최근 작업 기록이 없습니다.</p>
              ) : (
                <ul className="list">
                  {status.jobs.recent.map((job) => (
                    <li key={job.job_id}>
                      <div>
                        <p className="primary">Job {job.job_id}</p>
                        <p className="secondary">User {job.user_id}</p>
                      </div>
                      <div className="meta">
                        <span>{job.status}</span>
                        <strong>{formatTime(job.updated_at)}</strong>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
            <article className="panel">
              <div className="panel-head">
                <h2>최근 게시물</h2>
                <span className="badge">{status.latest_posts.length}건</span>
              </div>
              {loading ? (
                <p className="muted">데이터를 불러오는 중…</p>
              ) : status.latest_posts.length === 0 ? (
                <p className="muted">아직 생성된 글이 없습니다.</p>
              ) : (
                <ul className="list">
                  {status.latest_posts.map((post) => (
                    <li key={post.post_id}>
                      <div>
                        <p className="primary">{post.title}</p>
                        <p className="secondary">User {post.user_id}</p>
                      </div>
                      <div className="meta">
                        <span>생성</span>
                        <strong>{formatTime(post.created_at)}</strong>
                        <button
                          type="button"
                          className="ghost small"
                          onClick={() => handlePostDetail(post.post_id)}
                        >
                          상세 보기
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </article>
          </section>
        </>
      )}

      {detailOpen && (
        <div className="modal-backdrop" onClick={() => setDetailOpen(false)}>
          <div className="modal" onClick={(event) => event.stopPropagation()}>
            <div className="panel-head">
              <h2>게시물 상세</h2>
              <button type="button" className="ghost small" onClick={() => setDetailOpen(false)}>
                닫기
              </button>
            </div>
            {postLoading ? (
              <p className="muted">상세 정보를 불러오는 중…</p>
            ) : postError ? (
              <p className="form-error">{postError}</p>
            ) : !selectedPost ? (
              <p className="muted">최근 게시물에서 상세 보기를 선택하세요.</p>
            ) : (
              <div className="detail-body">
                <div className="detail-head">
                  <div>
                    <p className="primary">{selectedPost.title}</p>
                    <p className="secondary">User {selectedPost.user_id}</p>
                  </div>
                  <div className="meta">
                    <span>생성</span>
                    <strong>{formatTime(selectedPost.created_at)}</strong>
                  </div>
                </div>
                <div className="content-block">{selectedPost.content}</div>
                <div className="action-row">
                  <button
                    type="button"
                    onClick={() => handlePublishPost(selectedPost.post_id, selectedPost.user_id)}
                    disabled={isSubmitting}
                  >
                    이 글 네이버에 게시
                  </button>
                  <button type="button" className="ghost" onClick={() => setDetailOpen(false)}>
                    닫기
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {activeView === "naver" && (
      <section className="panel naver">
          <div className="panel-head">
            <h2>네이버 블로그 연동</h2>
            <span className="badge">OAuth</span>
          </div>
          <p className="muted">
            서버에 저장된 Client 정보로 네이버 인증을 진행한 뒤 게시물을 발행할 수 있습니다.
          </p>
          <div className="form-grid">
            <label>
              <span>user_id</span>
              <input
                value={naverUserId}
                onChange={(event) => setNaverUserId(event.target.value)}
                placeholder="예: my-user"
              />
            </label>
            <label>
              <span>API Key (선택)</span>
              <input
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                placeholder="X-API-KEY"
              />
            </label>
          </div>

          {naverError && <p className="form-error">{naverError}</p>}
          {naverMessage && <p className="form-success">{naverMessage}</p>}

          <div className="action-row">
            <button type="button" onClick={handleNaverSet} disabled={isSubmitting}>
              Client 등록
            </button>
            <button type="button" onClick={handleNaverLink} disabled={isSubmitting}>
              인증 링크 생성
            </button>
            <button type="button" onClick={handleNaverPublish} disabled={isSubmitting}>
              최신 글 게시
            </button>
            {authorizeUrl && (
              <a className="ghost" href={authorizeUrl} target="_blank" rel="noreferrer">
                네이버 인증 열기
              </a>
            )}
          </div>
        </section>
      )}

      {activeView === "profile" && (
        <section className="panel naver">
          <div className="panel-head">
            <h2>프로필/텔레그램 인증</h2>
          </div>
          <div className="form-grid">
            <label>
              <span>연결된 telegram_id</span>
              <input value={profile?.telegram_id ?? "-"} readOnly className="readonly" />
            </label>
          </div>
          <p className="muted">
            1) 텔레그램 인증하기 2) start_command를 복사해 봇에 전송 3) 인증 완료 버튼으로 반영 확인
          </p>
          <p className="muted">인증 번호는 5분동안 유효합니다.</p>
          {profileLoading && <p className="muted">프로필 정보를 불러오는 중…</p>}
          {profileError && <p className="form-error">{profileError}</p>}
          {profileMessage && <p className="form-success">{profileMessage}</p>}
          {telegramChallenge && (
            <div className="content-block">
              <p className="primary">nonce: {telegramChallenge.nonce}</p>
              <p className="secondary">start_command: {telegramChallenge.start_command}</p>
              <p className="secondary">만료: {telegramChallenge.expires_in}초</p>
              <div className="action-row">
                <button
                  type="button"
                  className="ghost small"
                  onClick={() => navigator.clipboard.writeText(telegramChallenge.start_command)}
                >
                  start_command 복사
                </button>
              </div>
            </div>
          )}
          <div className="action-row">
            <button type="button" onClick={handleProfileRefresh} disabled={profileLoading || profileSubmitting}>
              인증 완료
            </button>
            <button type="button" onClick={handleTelegramChallenge} disabled={profileLoading || profileSubmitting}>
              텔레그램 인증하기
            </button>
          </div>
        </section>
      )}

      {activeView === "overview" && (
        <section className="cta">
          <div>
            <h2>허브가 안정적으로 돌고 있어요</h2>
            <p>
              ALB + ACM 구성 후에도 이 화면에서 큐와 게시 상태를 바로 확인할 수 있습니다.
            </p>
          </div>
          <div className="cta-actions">
            <button type="button" onClick={() => window.location.reload()}>
              새로고침
            </button>
            <a href="/health" className="ghost">
              헬스체크 확인
            </a>
          </div>
        </section>
      )}

      <nav className="bottom-nav">
        <button
          type="button"
          className={`ghost nav-btn ${activeView === "overview" ? "active" : ""}`}
          onClick={() => moveView("overview")}
        >
          개요
        </button>
        <button
          type="button"
          className={`ghost nav-btn ${activeView === "activity" ? "active" : ""}`}
          onClick={() => moveView("activity")}
        >
          작업
        </button>
        <button
          type="button"
          className={`ghost nav-btn ${activeView === "naver" ? "active" : ""}`}
          onClick={() => moveView("naver")}
        >
          네이버
        </button>
        <button
          type="button"
          className={`ghost nav-btn ${activeView === "profile" ? "active" : ""}`}
          onClick={() => moveView("profile")}
        >
          프로필
        </button>
      </nav>
    </div>
  );
}
