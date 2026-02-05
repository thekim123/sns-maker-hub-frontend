import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { getNaverLoginUrl } from "./App";

type JsonValue = Record<string, unknown>;

const makeResponse = (data: JsonValue, status = 200): Response =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  }) as Response;

const baseStatus = {
  ok: true,
  server_time: "2026-02-05T12:00:00Z",
  uptime_seconds: 600,
  users: { registered: 3 },
  jobs: {
    queued: 2,
    processing: 1,
    done: 9,
    recent: [{ job_id: "job-1", user_id: "user-1", status: "done", updated_at: "2026-02-05T12:00:00Z" }]
  },
  naver: { linked_accounts: 1 },
  latest_posts: [{ post_id: "post-1", user_id: "user-1", title: "테스트 글", created_at: "2026-02-05T12:00:00Z" }]
};

const setupFetch = (options?: {
  authOk?: boolean;
  profileSequence?: Array<{ user_id: string; telegram_id: string | null }>;
  challengeStatus?: number;
  challengeDetail?: string;
  challengeData?: JsonValue;
  naverLinkStatus?: number;
  naverLinkData?: JsonValue;
}) => {
  let profileIndex = 0;
  let jobIndex = 0;
  const profileSequence = options?.profileSequence ?? [{ user_id: "user-1", telegram_id: null }];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();

    if (url === "/auth/status") {
      if (options?.authOk === false) return makeResponse({ ok: false });
      return makeResponse({ ok: true, user_id: "user-1" });
    }
    if (url === "/api/status") return makeResponse(baseStatus);
    if (url === "/profile" && method === "GET") {
      const current = profileSequence[Math.min(profileIndex, profileSequence.length - 1)];
      profileIndex += 1;
      return makeResponse({ ok: true, profile: current });
    }
    if (url === "/profile/telegram/challenge" && method === "POST") {
      if (options?.challengeStatus && options.challengeStatus >= 400) {
        return makeResponse({ detail: options.challengeDetail ?? "bad_request" }, options.challengeStatus);
      }
      return makeResponse(
        options?.challengeData ?? {
          ok: true,
          nonce: "nonce-1",
          start_command: "/start nonce-1",
          expires_in: 300
        }
      );
    }
    if (url.startsWith("/naver/link") && method === "GET") {
      if (options?.naverLinkStatus && options.naverLinkStatus >= 400) {
        return makeResponse({ detail: "error" }, options.naverLinkStatus);
      }
      return makeResponse(options?.naverLinkData ?? { ok: true, authorize_url: "https://example.com/auth" });
    }
    if (url.startsWith("/posts/") && method === "GET") {
      return makeResponse({
        ok: true,
        post: {
          post_id: "post-1",
          user_id: "user-1",
          title: "테스트 글",
          content: "상세 내용",
          created_at: 1760000000
        }
      });
    }
    if (url === "/jobs" && method === "POST") {
      jobIndex += 1;
      return makeResponse({ ok: true, job_id: `job-git-${jobIndex}` });
    }
    if (url === "/auth/logout" && method === "POST") return makeResponse({ ok: true });
    if (url === "/naver/set" && method === "POST") return makeResponse({ ok: true });
    if (url === "/naver/publish" && method === "POST") return makeResponse({ ok: true });
    return makeResponse({ ok: true });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem("hub_access_token", "token-1");
  window.history.replaceState(null, "", "/");
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: () => Promise.resolve() },
    configurable: true
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("App", () => {
  it("로그인되지 않은 경우 로그인 화면을 보여준다", async () => {
    setupFetch({ authOk: false });
    render(<App />);
    expect(await screen.findByRole("heading", { name: "네이버 로그인" })).toBeInTheDocument();
  });

  it("다른 계정으로 로그인 버튼은 재인증 파라미터를 포함한다", async () => {
    expect(getNaverLoginUrl(false)).toBe("/auth/naver/login");
    expect(getNaverLoginUrl(true)).toBe("/auth/naver/login?auth_type=reprompt");
  });

  it("로그인된 경우 개요 지표를 렌더링한다", async () => {
    setupFetch();
    render(<App />);
    expect(await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" })).toBeInTheDocument();
    const queuedCard = screen.getByRole("heading", { name: "대기 작업" }).closest(".card");
    const doneCard = screen.getByRole("heading", { name: "완료됨" }).closest(".card");
    expect(queuedCard).not.toBeNull();
    expect(doneCard).not.toBeNull();
    await waitFor(() => {
      expect(within(queuedCard as HTMLElement).getByText("2")).toBeInTheDocument();
      expect(within(doneCard as HTMLElement).getByText("9")).toBeInTheDocument();
    });
  });

  it("하단 네비 버튼으로 화면 전환이 가능하다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "작업" }));
    expect(screen.getByRole("heading", { name: "최근 게시물" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "네이버" }));
    expect(screen.getByRole("heading", { name: "네이버 블로그 연동" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "프로필" }));
    expect(screen.getByText("연결된 telegram_id")).toBeInTheDocument();
  });

  it("햄버거 메뉴 드로어를 열고 닫을 수 있다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "메뉴" }));
    expect(screen.getByText("이동")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "프로필/텔레그램" }));
    await waitFor(() => {
      expect(screen.queryByText("이동")).not.toBeInTheDocument();
    });
  });

  it("텔레그램 인증하기로 nonce를 발급하고 command를 복사할 수 있다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "프로필" }));
    await user.click(screen.getByRole("button", { name: "텔레그램 인증하기" }));
    expect(await screen.findByText("start_command: /start nonce-1")).toBeInTheDocument();
    const copyButton = screen.getByRole("button", { name: "start_command 복사" });
    expect(copyButton).toBeInTheDocument();
    await user.click(copyButton);
  });

  it("인증 완료 버튼으로 프로필 재조회가 가능하다", async () => {
    setupFetch({
      profileSequence: [
        { user_id: "user-1", telegram_id: null },
        { user_id: "user-1", telegram_id: "123456789" }
      ]
    });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "프로필" }));
    expect(screen.getByDisplayValue("-")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "인증 완료" }));
    expect(await screen.findByDisplayValue("123456789")).toBeInTheDocument();
  });

  it("텔레그램 인증 실패 코드(max_attempts_reached)를 사용자 문구로 노출한다", async () => {
    setupFetch({ challengeStatus: 400, challengeDetail: "max_attempts_reached" });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "프로필" }));
    await user.click(screen.getByRole("button", { name: "텔레그램 인증하기" }));
    expect(await screen.findByText(/인증 실패 횟수\(5회\)/)).toBeInTheDocument();
  });

  it("네이버 인증 링크 생성 시 user_id가 비어있으면 오류를 보여준다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "네이버" }));
    const userIdInput = screen.getByPlaceholderText("예: my-user");
    await user.clear(userIdInput);
    await user.click(screen.getByRole("button", { name: "인증 링크 생성" }));
    expect(screen.getByText("user_id를 입력해주세요.")).toBeInTheDocument();
  });

  it("네이버 인증 링크 생성 성공 시 인증 링크를 노출한다", async () => {
    setupFetch({ naverLinkData: { ok: true, authorize_url: "https://example.com/naver-auth" } });
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "네이버" }));
    await user.click(screen.getByRole("button", { name: "인증 링크 생성" }));
    const link = await screen.findByRole("link", { name: "네이버 인증 열기" });
    expect(link).toHaveAttribute("href", "https://example.com/naver-auth");
  });

  it("작업 화면에서 상세 보기 클릭 시 상세 모달을 연다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "작업" }));
    await user.click(screen.getByRole("button", { name: "상세 보기" }));
    expect(await screen.findByRole("heading", { name: "게시물 상세" })).toBeInTheDocument();
    expect(screen.getByText("상세 내용")).toBeInTheDocument();
  });

  it("일일 회고 작업 저장 시 여러 repo_path에 대해 git_author_post 잡을 등록한다", async () => {
    const fetchMock = setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "작업" }));
    await user.type(screen.getByLabelText("author_query (이메일/이름)"), "alice@example.com");
    await user.type(screen.getByLabelText("repo_path (여러 개 가능)"), "D:\\workspace\\my-repo");
    await user.click(screen.getByRole("button", { name: "경로 추가" }));
    await user.type(screen.getByLabelText("repo_path (여러 개 가능)"), "D:\\workspace\\another-repo");
    await user.click(screen.getByRole("button", { name: "경로 추가" }));
    await user.type(screen.getByLabelText("since (YYYY-MM-DD)"), "2026-02-01");
    await user.type(screen.getByLabelText("until (YYYY-MM-DD)"), "2026-02-05");
    await user.clear(screen.getByLabelText("max_commits"));
    await user.type(screen.getByLabelText("max_commits"), "120");
    await user.click(screen.getByRole("button", { name: "일일 회고 작업 저장" }));

    const jobsCalls = fetchMock.mock.calls.filter(
      ([input, init]) => String(input) === "/jobs" && init?.method === "POST"
    );
    expect(jobsCalls).toHaveLength(2);
    const bodies = jobsCalls.map((call) => JSON.parse(String(call[1]?.body ?? "{}")));
    expect(bodies[0].user_id).toBe("user-1");
    expect(bodies[0].payload.task).toBe("git_author_post");
    expect(bodies[0].payload.repo_path).toBe("D:\\workspace\\my-repo");
    expect(bodies[1].payload.repo_path).toBe("D:\\workspace\\another-repo");
    expect(bodies[0].payload.author_query).toBe("alice@example.com");
    expect(bodies[0].payload.since).toBe("2026-02-01");
    expect(bodies[0].payload.until).toBe("2026-02-05");
    expect(bodies[0].payload.max_commits).toBe(120);
    expect(await screen.findByText(/작업 2건이 저장되었습니다\./)).toBeInTheDocument();
  });

  it("로그아웃 버튼 클릭 시 로그인 화면으로 돌아간다", async () => {
    setupFetch();
    const user = userEvent.setup();
    render(<App />);
    await screen.findByRole("heading", { name: "작업 큐와 게시 흐름을 한 눈에" });
    await user.click(screen.getByRole("button", { name: "로그아웃" }));
    expect(await screen.findByRole("heading", { name: "네이버 로그인" })).toBeInTheDocument();
  });
});
