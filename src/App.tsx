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

const emptyStatus: StatusResponse = {
  ok: false,
  server_time: "",
  uptime_seconds: 0,
  users: { registered: 0 },
  jobs: { queued: 0, processing: 0, done: 0, recent: [] },
  naver: { linked_accounts: 0 },
  latest_posts: []
};

export default function App() {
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
      setDetailOpen(true);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : "알 수 없는 오류");
    } finally {
      setPostLoading(false);
    }
  };

  const handleLogin = () => {
    setLoginError(null);
    window.location.href = "/auth/naver/login";
  };

  const handleLogout = async () => {
    try {
      await fetch("/auth/logout", { method: "POST" });
    } finally {
      window.localStorage.removeItem("hub_access_token");
      window.localStorage.removeItem("hub_token_expires_at");
      setIsLoggedIn(false);
      setAuthChecked(true);
    }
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
            <button type="button" onClick={handleLogin}>
              네이버로 로그인
            </button>
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="hero">
        <div>
          <p className="eyebrow">SNS Maker Hub</p>
          <h1>작업 큐와 게시 흐름을 한 눈에</h1>
          <p className="subtext">
            허브 상태, 작업 처리 현황, 네이버 게시 결과를 빠르게 확인하세요.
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
    </div>
  );
}
