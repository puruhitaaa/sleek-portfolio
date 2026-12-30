import { validateBase64Image } from "./image-validation";
import type { AllowedCloudinaryFolder } from "@/lib/security";

export interface ApiErrorPayload {
  status: number;
  value: { message: string } | string;
}

export type ApiResult<T> =
  | { data: T; error: null; status: number }
  | { data: null; error: ApiErrorPayload; status: number };

export interface BioDto {
  id: string;
  name: string;
  role: string;
  avatar: string;
  greeting: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommentRowDto {
  id: string;
  userId: string;
  content: string;
  createdAt: string;
}

export interface CommentWithUserDto {
  id: string;
  content: string;
  createdAt: string;
  user: {
    id: string;
    name: string;
    image: string | null;
  } | null;
}

export interface LogDto {
  id: string;
  title: string;
  content: string;
  category: string;
  isPublished: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface PostDto {
  id: string;
  title: string;
  content: string;
  publishedAt: string | null;
  isPinned: boolean | null;
  isPublished: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDto {
  id: string;
  name: string;
  image: string;
  description: string;
  websiteLink: string | null;
  githubLink: string | null;
  youtubeLink: string | null;
  isPinned: boolean | null;
  isPublished: boolean | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaginatedDto<T> {
  items: T[];
  nextCursor?: string;
}

export interface UploadedImageDto {
  secure_url: string;
  public_id: string;
}

export interface NowPlayingDto {
  isPlaying: boolean;
  songName?: string;
  artistName?: string;
  songURL?: string;
  imageURL?: string;
}

export interface SuccessDto {
  success: true;
}

export const getBaseUrl = () => {
  if (typeof window !== "undefined") return "";
  if (process.env.PORTFOLIO_INTERNAL_URL)
    return process.env.PORTFOLIO_INTERNAL_URL.replace(/\/$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return `http://localhost:${process.env.PORT ?? 3000}`;
};

function buildUrl(
  path: string,
  query?: Record<string, string | number | undefined>,
): string {
  const base = getBaseUrl();
  const params = new URLSearchParams();
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") {
        params.set(key, String(value));
      }
    }
  }
  const qs = params.toString();
  return `${base}${path}${qs ? `?${qs}` : ""}`;
}

async function requestJson<T>(
  path: string,
  options: {
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
    query?: Record<string, string | number | undefined>;
    body?: unknown;
  },
): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {};
  let serializedBody: string | undefined;
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    serializedBody = JSON.stringify(options.body);
  }

  try {
    const response = await fetch(buildUrl(path, options.query), {
      method: options.method,
      headers,
      body: serializedBody,
      credentials: "same-origin",
    });

    const text = await response.text();
    let parsed: unknown = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!response.ok) {
      const value =
        typeof parsed === "object" && parsed !== null && "message" in parsed
          ? { message: String((parsed as { message: unknown }).message) }
          : typeof parsed === "string" && parsed.trim()
            ? parsed
            : { message: response.statusText || "Request failed" };
      return {
        data: null,
        error: { status: response.status, value },
        status: response.status,
      };
    }

    return {
      data: parsed as T,
      error: null,
      status: response.status,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Network error";
    return {
      data: null,
      error: { status: 0, value: { message } },
      status: 0,
    };
  }
}

async function uploadImage(body: {
  image: string;
  folder: AllowedCloudinaryFolder;
}): Promise<ApiResult<UploadedImageDto>> {
  // Leave room for the JSON envelope below Vercel's 4.5 MB request limit.
  if (body.image.length <= 4_000_000) {
    return requestJson<UploadedImageDto>("/api/cloudinary/upload", {
      method: "POST",
      body,
    });
  }
  const failure = (
    status: number,
    message: string,
  ): ApiResult<UploadedImageDto> => ({
    data: null,
    status,
    error: { status, value: { message } },
  });
  const checked = validateBase64Image(body.image);
  if (!checked.valid) return failure(400, checked.error);
  const signed = await requestJson<{
    cloud: string;
    fields: Record<string, string>;
  }>("/api/cloudinary/sign", {
    method: "POST",
    body: { folder: body.folder, bytes: checked.byteLength },
  });
  if (signed.error) return signed;
  const { cloud, fields } = signed.data;
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  form.append("file", body.image.trim());
  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloud)}/image/upload`,
      {
        method: "POST",
        body: form,
        credentials: "omit",
        redirect: "error",
        signal: AbortSignal.timeout(60000),
      },
    );
    if (res.ok) {
      const file = (await res.json()) as UploadedImageDto & { bytes: number };
      if (
        file.public_id === `${body.folder}/${fields.public_id}` &&
        file.bytes === checked.byteLength &&
        file.secure_url.startsWith("https://res.cloudinary.com/")
      ) {
        return {
          data: { public_id: file.public_id, secure_url: file.secure_url },
          status: 200,
          error: null,
        };
      }
    }
  } catch {
    return failure(502, "Could not reach Cloudinary");
  }
  return failure(502, "Failed to upload image");
}

const guestbookApi = Object.assign(
  ({ id }: { id: string }) => {
    const encoded = encodeURIComponent(id);
    return {
      put: (body: { content: string }) =>
        requestJson<CommentRowDto>(`/api/guestbook/${encoded}`, {
          method: "PUT",
          body,
        }),
      delete: () =>
        requestJson<SuccessDto>(`/api/guestbook/${encoded}`, {
          method: "DELETE",
        }),
    };
  },
  {
    get: (opts?: { query?: { limit?: number; cursor?: string } }) =>
      requestJson<PaginatedDto<CommentWithUserDto>>("/api/guestbook", {
        method: "GET",
        query: opts?.query,
      }),
    post: (body: { content: string }) =>
      requestJson<CommentRowDto>("/api/guestbook", {
        method: "POST",
        body,
      }),
  },
);

const logsApi = Object.assign(
  ({ id }: { id: string }) => {
    const encoded = encodeURIComponent(id);
    return {
      put: (body: { title: string; content: string; category: string }) =>
        requestJson<LogDto>(`/api/logs/${encoded}`, {
          method: "PUT",
          body,
        }),
      delete: () =>
        requestJson<SuccessDto>(`/api/logs/${encoded}`, {
          method: "DELETE",
        }),
      publish: {
        patch: () =>
          requestJson<LogDto>(`/api/logs/${encoded}/publish`, {
            method: "PATCH",
          }),
      },
    };
  },
  {
    get: (opts?: {
      query?: {
        limit?: number;
        cursor?: string;
        category?: string;
        published?: "all" | "published";
        sort?: "newest" | "oldest";
      };
    }) =>
      requestJson<PaginatedDto<LogDto>>("/api/logs", {
        method: "GET",
        query: opts?.query,
      }),
    post: (body: { title: string; content: string; category: string }) =>
      requestJson<LogDto>("/api/logs", {
        method: "POST",
        body,
      }),
  },
);

const postsApi = Object.assign(
  ({ id }: { id: string }) => {
    const encoded = encodeURIComponent(id);
    return {
      get: () =>
        requestJson<PostDto>(`/api/posts/${encoded}`, {
          method: "GET",
        }),
      put: (body: { title: string; content: string }) =>
        requestJson<PostDto>(`/api/posts/${encoded}`, {
          method: "PUT",
          body,
        }),
      delete: () =>
        requestJson<SuccessDto>(`/api/posts/${encoded}`, {
          method: "DELETE",
        }),
      pin: {
        patch: () =>
          requestJson<PostDto>(`/api/posts/${encoded}/pin`, {
            method: "PATCH",
          }),
      },
      publish: {
        patch: () =>
          requestJson<PostDto>(`/api/posts/${encoded}/publish`, {
            method: "PATCH",
          }),
      },
    };
  },
  {
    get: (opts?: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: "newest" | "oldest";
      };
    }) =>
      requestJson<PaginatedDto<PostDto>>("/api/posts", {
        method: "GET",
        query: opts?.query,
      }),
    post: (body: { title: string; content: string }) =>
      requestJson<PostDto>("/api/posts", {
        method: "POST",
        body,
      }),
  },
);

const projectsApi = Object.assign(
  ({ id }: { id: string }) => {
    const encoded = encodeURIComponent(id);
    return {
      put: (body: {
        name: string;
        description: string;
        image: string;
        imageUrl?: string;
        websiteLink?: string | null;
        githubLink?: string | null;
        youtubeLink?: string | null;
      }) =>
        requestJson<ProjectDto>(`/api/projects/${encoded}`, {
          method: "PUT",
          body,
        }),
      delete: (body?: { imageUrl?: string }) =>
        requestJson<SuccessDto>(`/api/projects/${encoded}`, {
          method: "DELETE",
          body,
        }),
      pin: {
        patch: () =>
          requestJson<ProjectDto>(`/api/projects/${encoded}/pin`, {
            method: "PATCH",
          }),
      },
      publish: {
        patch: () =>
          requestJson<ProjectDto>(`/api/projects/${encoded}/publish`, {
            method: "PATCH",
          }),
      },
    };
  },
  {
    get: (opts?: {
      query?: {
        limit?: number;
        cursor?: string;
        sort?: "newest" | "oldest";
      };
    }) =>
      requestJson<PaginatedDto<ProjectDto>>("/api/projects", {
        method: "GET",
        query: opts?.query,
      }),
    post: (body: {
      name: string;
      description: string;
      image: string;
      websiteLink?: string | null;
      githubLink?: string | null;
      youtubeLink?: string | null;
    }) =>
      requestJson<ProjectDto>("/api/projects", {
        method: "POST",
        body,
      }),
  },
);

export const api = {
  bio: {
    get: () => requestJson<BioDto>("/api/bio", { method: "GET" }),
    put: (body: {
      name?: string;
      role?: string;
      avatar?: string;
      greeting?: string;
      content?: string;
    }) => requestJson<BioDto>("/api/bio", { method: "PUT", body }),
  },
  guestbook: guestbookApi,
  logs: logsApi,
  posts: postsApi,
  projects: projectsApi,
  cloudinary: {
    upload: {
      post: uploadImage,
    },
    delete: {
      post: (body: { publicId: string }) =>
        requestJson<SuccessDto>("/api/cloudinary/delete", {
          method: "POST",
          body,
        }),
    },
  },
  spotify: {
    "now-playing": {
      get: () =>
        requestJson<NowPlayingDto>("/api/spotify/now-playing", {
          method: "GET",
        }),
    },
  },
};
