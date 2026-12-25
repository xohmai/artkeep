#!/usr/bin/env python3
"""
Artkeep 零依赖 Python 3 客户端脚本（仅用标准库，兼容 Python 3.8+）。
当本机未安装 Node.js 或 artkeep CLI 时，作为 Agent Skill 的直接兜底工具使用。
所有成功输出均为 UTF-8 JSON（stdout），错误信息输出到 stderr 并以非零码退出。
"""

from __future__ import annotations

import argparse
import datetime
import http.client
import json
import mimetypes
import os
import pathlib
import re
import ssl
import sys
import urllib.parse
import uuid

ID_RE = re.compile(r"^[0-9abcdefghjkmnpqrstvwxyz]{6}$")
IGNORED_NAMES = {".git", "node_modules", ".DS_Store", "Thumbs.db", "desktop.ini"}
ENV_FILE_RE = re.compile(r"^\.env(\.|$)")
ENV_TEMPLATE_RE = re.compile(r"\.(example|sample|template)$", re.IGNORECASE)
TEXT_LIKE_KINDS = {"markdown", "csv", "json", "text", "code"}
DEFAULT_READ_LIMIT = 256 * 1024
CHUNK_SIZE = 64 * 1024


class ArtkeepError(Exception):
    pass


def format_bytes(size: int) -> str:
    if size < 1024:
        return f"{size} B"
    for unit in ("KB", "MB", "GB"):
        size_f = size / 1024.0
        if size_f < 1024 or unit == "GB":
            return f"{size_f:.1f} {unit}"
        size = int(size_f)
    return f"{size} B"


def iso_time(ms: int) -> str:
    return datetime.datetime.fromtimestamp(ms / 1000.0, tz=datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def default_config_path() -> pathlib.Path:
    env_path = os.environ.get("ARTKEEP_CONFIG", "").strip()
    return pathlib.Path(env_path) if env_path else pathlib.Path.home() / ".artkeep"


def normalize_server(raw: str) -> str:
    trimmed = raw.strip()
    if not trimmed:
        raise ArtkeepError("请提供服务端地址，例如 http://localhost:8787")
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", trimmed):
        trimmed = "http://" + trimmed
    parsed = urllib.parse.urlsplit(trimmed)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ArtkeepError(f"服务端地址格式不对：{raw}")
    clean_path = parsed.path.rstrip("/")
    return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, clean_path, "", "")).rstrip("/")


def read_config(path: pathlib.Path) -> dict:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("server"), str) and isinstance(data.get("token"), str):
            return {"server": normalize_server(data["server"]), "token": data["token"].strip()}
    except ArtkeepError:
        raise
    except Exception as exc:
        raise ArtkeepError(f"配置文件格式已损坏（{path}）：{exc}") from exc
    return {}


def write_config(path: pathlib.Path, server: str, token: str, user: dict | None = None, key_prefix: str = "") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    payload = {"server": normalize_server(server), "token": token.strip()}
    if user:
        payload["user"] = {"id": user.get("id", ""), "name": user.get("name", ""), "handle": user.get("handle", "")}
    if key_prefix:
        payload["keyPrefix"] = key_prefix
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def resolve_auth(args: argparse.Namespace) -> tuple[str, str]:
    cfg_path = pathlib.Path(args.config) if getattr(args, "config", None) else default_config_path()
    saved = read_config(cfg_path)
    raw_server = (getattr(args, "server", None) or "").strip() or os.environ.get("ARTKEEP_SERVER", "").strip() or saved.get("server", "")
    token = (getattr(args, "token", None) or "").strip() or os.environ.get("ARTKEEP_TOKEN", "").strip() or saved.get("token", "")
    if not raw_server or not token:
        raise ArtkeepError(
            "还没有配置 Artkeep 登录凭证。请设置环境变量 ARTKEEP_SERVER 和 ARTKEEP_TOKEN，"
            "或运行本脚本的 login --server <地址> --token <API密钥> 保存到 ~/.artkeep"
        )
    return normalize_server(raw_server), token


class Client:
    def __init__(self, server: str, token: str):
        self.server = normalize_server(server)
        self.token = token
        parsed = urllib.parse.urlsplit(self.server)
        self.scheme = parsed.scheme
        self.host = parsed.hostname or ""
        self.port = parsed.port or (443 if self.scheme == "https" else 80)
        self.base_path = parsed.path.rstrip("/")

    def _connect(self) -> http.client.HTTPConnection:
        if self.scheme == "https":
            return http.client.HTTPSConnection(self.host, self.port, timeout=120, context=ssl.create_default_context())
        return http.client.HTTPConnection(self.host, self.port, timeout=120)

    def _handle_error(self, status: int, body_bytes: bytes) -> None:
        parsed = None
        try:
            parsed = json.loads(body_bytes.decode("utf-8", errors="replace"))
        except Exception:
            pass
        err = parsed.get("error") if isinstance(parsed, dict) else None
        code = err.get("code") if isinstance(err, dict) else None
        msg = err.get("message") if isinstance(err, dict) else None
        if status == 401 and code == "unauthorized":
            raise ArtkeepError("这把密钥没有效：可能写错了、过期了，或者被吊销了。请重新配置 ARTKEEP_TOKEN 或运行 login")
        raise ArtkeepError(msg or f"请求没有成功（HTTP {status}）")

    def request_json(self, method: str, api_path: str, payload: dict | None = None):
        headers = {"Accept": "application/json", "Authorization": f"Bearer {self.token}"}
        body: bytes | None = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        conn = self._connect()
        try:
            conn.request(method, f"{self.base_path}/api{api_path}", body=body, headers=headers)
            resp = conn.getresponse()
            raw = resp.read()
        except OSError as exc:
            raise ArtkeepError(f"连不上服务端 {self.server}：{exc}") from exc
        finally:
            conn.close()
        if resp.status < 200 or resp.status >= 300:
            self._handle_error(resp.status, raw)
        return json.loads(raw.decode("utf-8"))

    def upload_multipart(self, api_path: str, meta: dict, files: list[dict]):
        boundary = f"----ArtkeepPy{uuid.uuid4().hex}"
        b_bytes = boundary.encode("ascii")
        meta_bytes = json.dumps(meta, ensure_ascii=False).encode("utf-8")
        meta_part = (
            b"--" + b_bytes + b"\r\n"
            b'Content-Disposition: form-data; name="meta"\r\n'
            b"\r\n" + meta_bytes + b"\r\n"
        )

        def escape_param(text: str) -> str:
            return text.replace("\r", "%0D").replace("\n", "%0A").replace('"', "%22")

        parts_headers: list[bytes] = []
        total_len = len(meta_part)
        for item in files:
            name_esc = escape_param(item["relPath"])
            fname_esc = escape_param(os.path.basename(item["relPath"]))
            ctype = mimetypes.guess_type(item["relPath"])[0] or "application/octet-stream"
            hdr = (
                f'--{boundary}\r\n'
                f'Content-Disposition: form-data; name="{name_esc}"; filename="{fname_esc}"\r\n'
                f'Content-Type: {ctype}\r\n\r\n'
            ).encode("utf-8")
            parts_headers.append(hdr)
            total_len += len(hdr) + item["size"] + 2  # trailing \r\n

        closing = b"--" + b_bytes + b"--\r\n"
        total_len += len(closing)

        conn = self._connect()
        try:
            conn.putrequest("POST", f"{self.base_path}/api{api_path}")
            conn.putheader("Accept", "application/json")
            conn.putheader("Authorization", f"Bearer {self.token}")
            conn.putheader("Content-Type", f"multipart/form-data; boundary={boundary}")
            conn.putheader("Content-Length", str(total_len))
            conn.endheaders()

            conn.send(meta_part)
            for item, hdr in zip(files, parts_headers):
                conn.send(hdr)
                with open(item["absPath"], "rb") as fh:
                    while True:
                        chunk = fh.read(CHUNK_SIZE)
                        if not chunk:
                            break
                        conn.send(chunk)
                conn.send(b"\r\n")
            conn.send(closing)

            resp = conn.getresponse()
            raw = resp.read()
        except OSError as exc:
            raise ArtkeepError(f"上传到服务端 {self.server} 失败：{exc}") from exc
        finally:
            conn.close()

        if resp.status < 200 or resp.status >= 300:
            self._handle_error(resp.status, raw)
        return json.loads(raw.decode("utf-8"))

    def download_file(self, content_id: str, dest: pathlib.Path | None = None, read_limit: int = DEFAULT_READ_LIMIT):
        conn = self._connect()
        try:
            conn.request(
                "GET",
                f"{self.base_path}/api/files/{urllib.parse.quote(content_id, safe='')}/content",
                headers={"Authorization": f"Bearer {self.token}"},
            )
            resp = conn.getresponse()
            if resp.status < 200 or resp.status >= 300:
                raw = resp.read()
                self._handle_error(resp.status, raw)
            declared = int(resp.getheader("Content-Length") or "0")
            if dest is not None:
                dest.parent.mkdir(parents=True, exist_ok=True)
                written = 0
                with open(dest, "wb") as fh:
                    while True:
                        chunk = resp.read(CHUNK_SIZE)
                        if not chunk:
                            break
                        fh.write(chunk)
                        written += len(chunk)
                return {"written": written}
            chunks = []
            received = 0
            truncated = False
            while True:
                to_read = min(CHUNK_SIZE, read_limit - received + 1)
                chunk = resp.read(to_read)
                if not chunk:
                    break
                room = read_limit - received
                if len(chunk) > room:
                    chunks.append(chunk[:room])
                    received += room
                    truncated = True
                    break
                chunks.append(chunk)
                received += len(chunk)
            text = b"".join(chunks).decode("utf-8", errors="replace").rstrip("\ufffd")
            return {"text": text, "total": max(declared, received), "truncated": truncated}
        except OSError as exc:
            raise ArtkeepError(f"连不上服务端 {self.server}：{exc}") from exc
        finally:
            conn.close()


def is_ignored(name: str) -> bool:
    if name in IGNORED_NAMES:
        return True
    return bool(ENV_FILE_RE.match(name) and not ENV_TEMPLATE_RE.search(name))


def collect_local_paths(inputs: list[str]) -> list[dict]:
    if not inputs or any(not item.strip() for item in inputs):
        raise ArtkeepError("请指定要发布的文件或目录路径")
    resolved = [pathlib.Path(item).resolve() for item in inputs]
    files: list[dict] = []
    seen: set[str] = set()

    def add_file(rel_path: str, abs_path: pathlib.Path, size: int) -> None:
        key = rel_path.lower()
        if key in seen:
            raise ArtkeepError(f"存在重复的文件路径：{rel_path}。可以把它们放进同一目录后再发布")
        seen.add(key)
        files.append({"relPath": rel_path, "absPath": str(abs_path), "size": size})

    for abs_path in resolved:
        if not abs_path.exists():
            raise ArtkeepError(f"找不到文件或目录：{abs_path}")
        if abs_path.is_file():
            add_file(abs_path.name, abs_path, abs_path.stat().st_size)
        elif abs_path.is_dir():
            prefix = "" if len(resolved) == 1 else abs_path.name
            for root, dirs, filenames in os.walk(abs_path, followlinks=False):
                dirs[:] = sorted(d for d in dirs if not is_ignored(d) and not os.path.islink(os.path.join(root, d)))
                for fname in sorted(filenames):
                    if is_ignored(fname):
                        continue
                    full = pathlib.Path(root) / fname
                    if full.is_symlink() or not full.is_file():
                        continue
                    inside = full.relative_to(abs_path).as_posix()
                    rel = f"{prefix}/{inside}" if prefix else inside
                    add_file(rel, full, full.stat().st_size)
        else:
            raise ArtkeepError(f"不支持的路径类型：{abs_path}")

    if not files:
        raise ArtkeepError("目标目录里没有可发布的文件")
    files.sort(key=lambda item: item["relPath"])
    return files


def detect_project_name(target: str) -> str:
    p = pathlib.Path(target).resolve()
    cur = p.parent if p.is_file() else p
    while True:
        if (cur / ".git").exists():
            return cur.name.strip()[:60]
        if cur.parent == cur:
            return ""
        cur = cur.parent


def default_title_for(target: str) -> str:
    p = pathlib.Path(target).resolve()
    if p.is_file() and p.stem:
        return p.stem[:120]
    return (p.name or "未命名工件")[:120]


def safe_resolve_inside(root_dir: pathlib.Path, rel_path: str) -> pathlib.Path:
    root = root_dir.resolve()
    segments = [seg for seg in rel_path.split("/") if seg]
    if not segments or any(seg in (".", "..") or "\\" in seg or ":" in seg for seg in segments):
        raise ArtkeepError(f"文件路径不合法：{rel_path}")
    target = (root.joinpath(*segments)).resolve()
    try:
        target.relative_to(root)
    except ValueError as exc:
        raise ArtkeepError(f"文件路径超出目标目录：{rel_path}") from exc
    return target


def artifact_url(server: str, artifact_id: str, version: int | None = None, file_path: str | None = None) -> str:
    params = {}
    if version is not None:
        params["v"] = str(version)
    if file_path:
        params["f"] = file_path
    q = urllib.parse.urlencode(params)
    base = f"{server}/a/{urllib.parse.quote(artifact_id, safe='')}"
    return f"{base}?{q}" if q else base


def share_url(server: str, token: str) -> str:
    return f"{server}/s/{urllib.parse.quote(token, safe='')}"


def pick_version(detail: dict, version_num: int | None) -> dict:
    versions = detail["artifact"]["versions"]
    if not versions:
        raise ArtkeepError("这个工件还没有版本")
    if version_num is None:
        return versions[-1]
    for ver in versions:
        if ver["number"] == version_num:
            return ver
    raise ArtkeepError(f"「{detail['artifact']['title']}」没有 v{version_num}，现在的版本是 v1 到 v{versions[-1]['number']}")


def locate_file(version: dict, requested: str) -> dict:
    wanted = re.sub(r"^\./", "", requested.strip().replace("\\", "/"))
    segments = [seg for seg in wanted.split("/") if seg]
    if not segments or "\\" in wanted or ".." in segments:
        raise ArtkeepError(f"文件路径不合法：{requested}")
    lower = wanted.lower()
    files = version["files"]
    for f in files:
        if f["path"] == wanted:
            return f
    for f in files:
        if f["path"].lower() == lower:
            return f
    tail = [f for f in files if f["path"].lower().endswith("/" + lower)]
    if len(tail) == 1:
        return tail[0]
    if len(tail) > 1:
        names = "\n".join("  " + f["path"] for f in tail)
        raise ArtkeepError(f"有几个文件都对得上「{requested}」，请写完整路径：\n{names}")
    listing = "\n".join("  " + f["path"] for f in files[:30])
    raise ArtkeepError(f"v{version['number']} 里没有「{requested}」。这个版本的文件有：\n{listing}")


def is_printable(file_info: dict) -> bool:
    return file_info.get("kind") in TEXT_LIKE_KINDS or str(file_info.get("contentType", "")).startswith("text/")


def author_name(detail: dict, author_id: str) -> str:
    return (detail.get("authors", {}).get(author_id) or {}).get("name") or "已删除的成员"


def sort_comments(detail: dict) -> list[dict]:
    comments = detail.get("comments") or []
    indexed = list(enumerate(comments))
    indexed.sort(key=lambda pair: (pair[1]["createdAt"], -pair[0]))
    return [
        {
            "id": c["id"],
            "versionNumber": c["versionNumber"],
            "author": author_name(detail, c["authorId"]),
            "byAgent": bool(c.get("byAgent")),
            "createdAt": iso_time(c["createdAt"]),
            "body": c["body"],
        }
        for _, c in indexed
    ]


def cmd_login(args: argparse.Namespace) -> dict:
    server = normalize_server(args.server)
    token = args.token.strip()
    if not token:
        raise ArtkeepError("API 密钥不能为空")
    client = Client(server, token)
    me = client.request_json("GET", "/auth/me")
    cfg_path = pathlib.Path(args.config) if args.config else default_config_path()
    key_prefix = (me.get("key") or {}).get("prefix") or ""
    write_config(cfg_path, server, token, me.get("user"), key_prefix)
    return {"ok": True, "server": server, "config": str(cfg_path), "user": me.get("user"), "key": me.get("key")}


def cmd_whoami(client: Client, _args: argparse.Namespace) -> dict:
    me = client.request_json("GET", "/auth/me")
    return {"server": client.server, "user": me.get("user"), "key": me.get("key")}


def cmd_publish(client: Client, args: argparse.Namespace) -> dict:
    if args.team and args.private:
        raise ArtkeepError("--team 和 --private 不能同时使用")
    targets = list(args.targets)
    append_id = ""
    if len(targets) >= 2 and ID_RE.match(targets[0].strip()) and not os.path.exists(targets[0]):
        append_id = targets[0].strip().lower()
        targets = targets[1:]

    files = collect_local_paths(targets)
    limits = client.request_json("GET", "/meta")["limits"]
    if len(files) > limits["maxFilesPerVersion"]:
        raise ArtkeepError(f"一共 {len(files)} 个文件，超过每个版本最多 {limits['maxFilesPerVersion']} 个的上限")
    for item in files:
        if item["size"] > limits["maxFileSize"]:
            raise ArtkeepError(f"「{item['relPath']}」有 {format_bytes(item['size'])}，超过单个文件 {format_bytes(limits['maxFileSize'])} 的上限")
    total_size = sum(item["size"] for item in files)
    if total_size > limits["maxVersionSize"]:
        raise ArtkeepError(f"文件加起来有 {format_bytes(total_size)}，超过每个版本 {format_bytes(limits['maxVersionSize'])} 的上限")

    project = (args.project or "").strip() or detect_project_name(targets[0])
    title = (args.title or "").strip() or default_title_for(targets[0])
    meta: dict = {
        "title": title,
        "description": args.description or "",
        "tags": args.tag or [],
        "projectName": project,
        "mainPath": args.main or None,
        "message": args.message or "",
        "source": "cli",
    }
    if not append_id:
        if args.team:
            meta["visibility"] = "team"
        elif args.private:
            meta["visibility"] = "private"
    elif args.baseline is not None:
        meta["baseline"] = args.baseline

    api_path = f"/artifacts/{urllib.parse.quote(append_id, safe='')}/versions" if append_id else "/artifacts"
    artifact = client.upload_multipart(api_path, meta, files)
    version = artifact["versions"][-1]
    return {
        "id": artifact["id"],
        "title": artifact["title"],
        "visibility": artifact["visibility"],
        "version": version["number"],
        "mainPath": version["mainPath"],
        "fileCount": len(version["files"]),
        "size": sum(f["size"] for f in version["files"]),
        "url": artifact_url(client.server, artifact["id"]),
        "files": [f["path"] for f in version["files"]],
    }


def cmd_list(client: Client, args: argparse.Namespace) -> dict:
    params: dict[str, str] = {}
    if args.q:
        params["q"] = args.q.strip()
    if args.project:
        key = args.project.strip().lower()
        projects = client.request_json("GET", "/meta").get("projects") or []
        found = next((p for p in projects if p["id"].lower() == key), None) or next(
            (p for p in projects if p["name"].lower() == key), None
        )
        if not found:
            names = "、".join(p["name"] for p in projects) or "（还没有项目）"
            raise ArtkeepError(f"找不到项目「{args.project}」。现有的项目：{names}")
        params["projectId"] = found["id"]
    if args.kind:
        params["kinds"] = ",".join(args.kind)
    if args.visibility:
        params["visibility"] = args.visibility
    if args.all:
        params["includeAll"] = "1"
    if args.range:
        params["range"] = args.range
    if args.sort:
        params["sort"] = args.sort

    wanted_tags = [t.strip().lstrip("#").lower() for t in (args.tag or []) if t.strip()]
    if not wanted_tags:
        if args.offset is not None:
            params["offset"] = str(args.offset)
        if args.limit is not None:
            params["limit"] = str(args.limit)
        qs = urllib.parse.urlencode(params)
        page = client.request_json("GET", f"/artifacts?{qs}" if qs else "/artifacts")
        items = page["items"]
        total = page["total"]
    else:
        narrowed = dict(params)
        narrowed.setdefault("q", wanted_tags[0])
        narrowed["limit"] = "100"
        matched = []
        offset = 0
        while offset < 1000:
            narrowed["offset"] = str(offset)
            page = client.request_json("GET", "/artifacts?" + urllib.parse.urlencode(narrowed))
            batch = page["items"]
            for item in batch:
                own = {t.lower() for t in item.get("tags", [])}
                if all(tag in own for tag in wanted_tags):
                    matched.append(item)
            offset += len(batch)
            if not batch or offset >= page["total"]:
                break
        start = args.offset or 0
        limit = args.limit or 30
        total = len(matched)
        items = matched[start : start + limit]

    return {
        "total": total,
        "items": [
            {
                "id": item["id"],
                "title": item["title"],
                "description": item.get("description", ""),
                "tags": item.get("tags", []),
                "project": item.get("projectName"),
                "visibility": item.get("visibility"),
                "latestVersion": item.get("latestVersion"),
                "fileCount": item.get("fileCount"),
                "size": item.get("size"),
                "mainKind": item.get("mainKind"),
                "mainPath": item.get("mainPath"),
                "creator": item.get("creatorName"),
                "updatedAt": iso_time(item["updatedAt"]),
                "url": artifact_url(client.server, item["id"]),
            }
            for item in items
        ],
    }


def cmd_get(client: Client, args: argparse.Namespace) -> dict:
    detail = client.request_json("GET", f"/artifacts/{urllib.parse.quote(args.id.strip().lower(), safe='')}")
    artifact = detail["artifact"]
    version = pick_version(detail, args.v)
    file_info = locate_file(version, args.path) if args.path else None

    if file_info and args.out:
        out_path = pathlib.Path(args.out).resolve()
        if out_path.is_dir():
            out_path = out_path / os.path.basename(file_info["path"])
        client.download_file(file_info["contentId"], dest=out_path)
        return {"id": artifact["id"], "version": version["number"], "path": file_info["path"], "size": file_info["size"], "out": str(out_path)}

    if args.out:
        out_dir = pathlib.Path(args.out).resolve()
        saved = []
        for item in version["files"]:
            dest = safe_resolve_inside(out_dir, item["path"])
            client.download_file(item["contentId"], dest=dest)
            saved.append({"path": item["path"], "size": item["size"], "out": str(dest)})
        return {"id": artifact["id"], "version": version["number"], "out": str(out_dir), "fileCount": len(saved), "files": saved}

    if file_info:
        if not is_printable(file_info):
            raise ArtkeepError(f"「{file_info['path']}」是 {file_info['kind']} 类型的文件，没法当成文字读取。请用 --out <路径> 下载")
        res = client.download_file(file_info["contentId"], dest=None, read_limit=DEFAULT_READ_LIMIT)
        return {
            "id": artifact["id"],
            "version": version["number"],
            "path": file_info["path"],
            "size": file_info["size"],
            "kind": file_info["kind"],
            "truncated": res["truncated"],
            "content": res["text"],
        }

    comments = sort_comments(detail)
    return {
        "id": artifact["id"],
        "title": artifact["title"],
        "description": artifact["description"],
        "tags": artifact["tags"],
        "project": detail.get("projectName"),
        "visibility": artifact["visibility"],
        "creator": author_name(detail, artifact["createdById"]),
        "createdAt": iso_time(artifact["createdAt"]),
        "updatedAt": iso_time(artifact["updatedAt"]),
        "url": artifact_url(client.server, artifact["id"]),
        "version": version["number"],
        "mainPath": version["mainPath"],
        "commentCount": len(comments),
        "comments": comments,
        "versions": [
            {
                "number": ver["number"],
                "createdAt": iso_time(ver["createdAt"]),
                "author": author_name(detail, ver["authorId"]),
                "source": ver["source"],
                "message": ver["message"],
                "mainPath": ver["mainPath"],
                "fileCount": len(ver["files"]),
            }
            for ver in artifact["versions"]
        ],
        "files": [{"path": f["path"], "size": f["size"], "kind": f["kind"]} for f in version["files"]],
    }


def cmd_comment(client: Client, args: argparse.Namespace) -> dict:
    aid = args.id.strip().lower()
    if args.body is None:
        detail = client.request_json("GET", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
        versions = detail["artifact"]["versions"]
        comments = sort_comments(detail)
        if args.v is not None:
            comments = [c for c in comments if c["versionNumber"] == args.v]
        return {
            "id": detail["artifact"]["id"],
            "title": detail["artifact"]["title"],
            "latestVersion": versions[-1]["number"] if versions else 0,
            "comments": comments,
        }

    body = args.body.strip()
    if not body:
        raise ArtkeepError("评论内容不能为空")
    target_v = args.v
    if target_v is None:
        detail = client.request_json("GET", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
        versions = detail["artifact"]["versions"]
        if not versions:
            raise ArtkeepError("这个工件还没有版本，没法评论")
        target_v = versions[-1]["number"]
    created = client.request_json("POST", f"/artifacts/{urllib.parse.quote(aid, safe='')}/comments", {"body": body, "versionNumber": target_v})
    return {
        "id": created["id"],
        "versionNumber": created["versionNumber"],
        "byAgent": bool(created.get("byAgent")),
        "createdAt": iso_time(created["createdAt"]),
        "body": created["body"],
    }


def merge_tags(current: list[str], add_tags: list[str], remove_tags: list[str]) -> list[str]:
    def norm(tag: str) -> str:
        return tag.strip().lstrip("#")[:20]

    removals = {norm(t).lower() for t in remove_tags if norm(t)}
    merged: list[str] = []
    for existing in current:
        clean = norm(existing)
        if clean and clean.lower() not in removals and not any(x.lower() == clean.lower() for x in merged):
            merged.append(clean)
    for incoming in add_tags:
        clean = norm(incoming)
        if clean and not any(x.lower() == clean.lower() for x in merged):
            merged.append(clean)
    if len(merged) > 8:
        raise ArtkeepError("标签最多 8 个")
    return merged


def cmd_update(client: Client, args: argparse.Namespace) -> dict:
    if args.team and args.private:
        raise ArtkeepError("--team 和 --private 不能同时使用")
    if args.description is not None and args.clear_description:
        raise ArtkeepError("--description 和 --clear-description 不能同时使用")
    if args.project is not None and args.clear_project:
        raise ArtkeepError("--project 和 --clear-project 不能同时使用")
    if args.tag is not None and (args.add_tag is not None or args.remove_tag is not None or args.clear_tags):
        raise ArtkeepError("--tag 不能和 --add-tag、--remove-tag 或 --clear-tags 同时使用")
    if args.clear_tags and (args.add_tag is not None or args.remove_tag is not None):
        raise ArtkeepError("--clear-tags 不能和 --add-tag 或 --remove-tag 同时使用")

    patch: dict = {}
    if args.title is not None:
        patch["title"] = args.title
    if args.clear_description:
        patch["description"] = ""
    elif args.description is not None:
        patch["description"] = args.description
    if args.clear_project:
        patch["projectName"] = ""
    elif args.project is not None:
        patch["projectName"] = args.project
    if args.team:
        patch["visibility"] = "team"
    elif args.private:
        patch["visibility"] = "private"

    needs_merge = args.add_tag is not None or args.remove_tag is not None
    if args.clear_tags:
        patch["tags"] = []
    elif args.tag is not None:
        patch["tags"] = args.tag

    if not needs_merge and not patch:
        raise ArtkeepError("请至少指定一项要修改的内容")

    aid = args.id.strip().lower()
    loaded = None
    if needs_merge:
        loaded = client.request_json("GET", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
        patch["tags"] = merge_tags(loaded["artifact"].get("tags", []), args.add_tag or [], args.remove_tag or [])

    artifact = client.request_json("PATCH", f"/artifacts/{urllib.parse.quote(aid, safe='')}", patch)
    if "projectName" in patch:
        project_name = patch["projectName"].strip() or None
    elif artifact.get("projectId") is None:
        project_name = None
    elif loaded and loaded["artifact"].get("projectId") == artifact.get("projectId"):
        project_name = loaded.get("projectName")
    else:
        try:
            project_name = client.request_json("GET", f"/artifacts/{urllib.parse.quote(artifact['id'], safe='')}").get("projectName")
        except ArtkeepError:
            project_name = None

    return {
        "id": artifact["id"],
        "title": artifact["title"],
        "description": artifact["description"],
        "tags": artifact["tags"],
        "project": project_name,
        "visibility": artifact["visibility"],
        "updatedAt": iso_time(artifact["updatedAt"]),
        "url": artifact_url(client.server, artifact["id"]),
    }


def cmd_visibility(client: Client, args: argparse.Namespace) -> dict:
    aid = args.id.strip().lower()
    artifact = client.request_json("PATCH", f"/artifacts/{urllib.parse.quote(aid, safe='')}", {"visibility": args.visibility})
    return {
        "id": artifact["id"],
        "title": artifact["title"],
        "visibility": artifact["visibility"],
        "url": artifact_url(client.server, artifact["id"]),
    }


def cmd_share(client: Client, args: argparse.Namespace) -> dict:
    aid = args.id.strip().lower()
    link = client.request_json(
        "POST",
        f"/artifacts/{urllib.parse.quote(aid, safe='')}/shares",
        {"expiresDays": args.days, "passphrase": args.passphrase, "allowDownload": not args.no_download},
    )
    return {
        "id": link["id"],
        "token": link["token"],
        "url": share_url(client.server, link["token"]),
        "expiresAt": link.get("expiresAt"),
        "hasPassphrase": bool(link.get("hasPassphrase")),
        "allowDownload": bool(link.get("allowDownload", True)),
    }


def cmd_unshare(client: Client, args: argparse.Namespace) -> dict:
    aid = args.id.strip().lower()
    detail = client.request_json("GET", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
    now_ms = int(datetime.datetime.now(tz=datetime.timezone.utc).timestamp() * 1000)
    shares = detail.get("shares") or []
    wanted = (args.share or "").strip()
    if not wanted:
        targets = [s for s in shares if s.get("revokedAt") is None and (s.get("expiresAt") is None or s["expiresAt"] > now_ms)]
    else:
        found = next((s for s in shares if s["id"] == wanted or s["token"] == wanted or s["token"] in wanted), None)
        if not found:
            raise ArtkeepError(f"「{detail['artifact']['title']}」没有这样一条分享链接")
        targets = [found]
    revoked = []
    for s in targets:
        client.request_json("DELETE", f"/artifacts/{urllib.parse.quote(aid, safe='')}/shares/{urllib.parse.quote(s['id'], safe='')}")
        revoked.append({"id": s["id"], "url": share_url(client.server, s["token"])})
    return {"revoked": revoked}


def cmd_delete(client: Client, args: argparse.Namespace) -> dict:
    if not args.yes:
        raise ArtkeepError("删除没法恢复。确定要删的话，请加上 --yes")
    aid = args.id.strip().lower()
    detail = client.request_json("GET", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
    client.request_json("DELETE", f"/artifacts/{urllib.parse.quote(aid, safe='')}")
    return {"ok": True, "id": detail["artifact"]["id"], "title": detail["artifact"]["title"]}


def positive_int(value: str) -> int:
    num = int(value)
    if num < 1:
        raise argparse.ArgumentTypeError("必须是大于等于 1 的整数")
    return num


def build_parser() -> argparse.ArgumentParser:
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--server", help="服务端地址（覆盖 ARTKEEP_SERVER 与 ~/.artkeep）")
    common.add_argument("--token", help="API 密钥（覆盖 ARTKEEP_TOKEN 与 ~/.artkeep）")
    common.add_argument("--config", help="凭证文件路径（默认 ~/.artkeep）")

    parser = argparse.ArgumentParser(prog="artkeep_api.py", description="Artkeep 零依赖 Python 3 客户端（输出 JSON）")
    sub = parser.add_subparsers(dest="command", required=True)

    p_login = sub.add_parser("login", parents=[common], help="验证并保存 API 密钥到 ~/.artkeep")
    p_login.set_defaults(server=None, token=None)

    sub.add_parser("whoami", parents=[common], help="查看当前登录账号")

    p_pub = sub.add_parser("publish", parents=[common], help="发布文件或目录；首参数为工件 ID 时追加版本")
    p_pub.add_argument("targets", nargs="+", help="文件路径/目录路径；追加版本时先写工件 ID 再写路径")
    p_pub.add_argument("--title", help="标题")
    p_pub.add_argument("--description", help="描述")
    p_pub.add_argument("--tag", action="append", default=[], help="标签（可重复）")
    p_pub.add_argument("--project", help="项目名称")
    p_pub.add_argument("--main", help="默认打开的入口文件（相对路径）")
    p_pub.add_argument("--message", help="版本发布说明")
    p_pub.add_argument("--baseline", type=positive_int, help="追加版本时的基线版本号")
    p_pub.add_argument("--team", action="store_true", help="在团队中开放")
    p_pub.add_argument("--private", action="store_true", help="仅自己和管理员可见")

    p_list = sub.add_parser("list", parents=[common], help="列出和筛选工件")
    p_list.add_argument("--q", help="关键词")
    p_list.add_argument("--tag", action="append", default=[], help="按标签筛选（可重复）")
    p_list.add_argument("--project", help="按项目筛选")
    p_list.add_argument("--kind", action="append", default=[], help="按文件类型筛选")
    p_list.add_argument("--visibility", choices=["private", "team"], help="按可见范围筛选")
    p_list.add_argument("--all", action="store_true", help="管理员包含其他成员的私密工件")
    p_list.add_argument("--range", choices=["day", "week", "month", "all"], help="时间范围")
    p_list.add_argument("--sort", choices=["updated", "created", "title"], help="排序方式")
    p_list.add_argument("--limit", type=positive_int, help="每页数量")
    p_list.add_argument("--offset", type=int, help="偏移量")

    p_get = sub.add_parser("get", parents=[common], help="读取工件详情、文本内容或下载文件")
    p_get.add_argument("id", help="工件 ID")
    p_get.add_argument("-v", type=positive_int, dest="v", help="版本号，默认最新")
    p_get.add_argument("--path", help="读取或下载版本内指定文件")
    p_get.add_argument("--out", help="下载到本地的路径（不给 --path 时下载整个版本到该目录）")

    p_comment = sub.add_parser("comment", parents=[common], help="查看或发表评论")
    p_comment.add_argument("id", help="工件 ID")
    p_comment.add_argument("body", nargs="?", help="评论内容；省略时列出评论")
    p_comment.add_argument("-v", type=positive_int, dest="v", help="版本号")

    p_upd = sub.add_parser("update", parents=[common], help="修改工件标题、描述、标签、项目或可见范围")
    p_upd.add_argument("id", help="工件 ID")
    p_upd.add_argument("--title", help="新的标题（1-120 字）")
    p_upd.add_argument("--description", help="新的描述（最多 500 字；传空字符串清空）")
    p_upd.add_argument("--clear-description", action="store_true", help="清空描述")
    p_upd.add_argument("--tag", action="append", default=None, help="替换全部标签（可重复）")
    p_upd.add_argument("--add-tag", action="append", default=None, help="追加标签（可重复）")
    p_upd.add_argument("--remove-tag", action="append", default=None, help="移除标签（可重复）")
    p_upd.add_argument("--clear-tags", action="store_true", help="清空全部标签")
    p_upd.add_argument("--project", help="归入项目（传空字符串移出项目）")
    p_upd.add_argument("--clear-project", action="store_true", help="移出当前项目")
    p_upd.add_argument("--team", action="store_true", help="在团队中开放")
    p_upd.add_argument("--private", action="store_true", help="仅自己和管理员可见")

    p_vis = sub.add_parser("visibility", parents=[common], help="修改工件可见范围")
    p_vis.add_argument("id", help="工件 ID")
    p_vis.add_argument("visibility", choices=["private", "team"], help="目标可见范围")

    p_share = sub.add_parser("share", parents=[common], help="创建公开分享链接")
    p_share.add_argument("id", help="工件 ID")
    p_share.add_argument("--days", type=positive_int, help="有效天数（1-3650）")
    p_share.add_argument("--passphrase", help="访问口令")
    p_share.add_argument("--no-download", action="store_true", help="禁止下载原件")

    p_unshare = sub.add_parser("unshare", parents=[common], help="撤回分享链接")
    p_unshare.add_argument("id", help="工件 ID")
    p_unshare.add_argument("--share", help="仅撤回指定分享 ID 或链接")

    p_del = sub.add_parser("delete", parents=[common], help="删除工件")
    p_del.add_argument("id", help="工件 ID")
    p_del.add_argument("--yes", action="store_true", help="确认删除")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.command == "login":
            if not args.server or not args.token:
                raise ArtkeepError("login 需要同时提供 --server <地址> 和 --token <API密钥>")
            result = cmd_login(args)
        else:
            server, token = resolve_auth(args)
            client = Client(server, token)
            handlers = {
                "whoami": cmd_whoami,
                "publish": cmd_publish,
                "update": cmd_update,
                "list": cmd_list,
                "get": cmd_get,
                "comment": cmd_comment,
                "visibility": cmd_visibility,
                "share": cmd_share,
                "unshare": cmd_unshare,
                "delete": cmd_delete,
            }
            result = handlers[args.command](client, args)
        sys.stdout.write(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
        return 0
    except ArtkeepError as exc:
        sys.stderr.write(f"artkeep_api: {exc}\n")
        return 1


if __name__ == "__main__":
    sys.exit(main())
