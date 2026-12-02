"""Compare a recursive Drive scan to the sources of the published guides."""
import argparse
from collections import defaultdict
from datetime import datetime
import json
from pathlib import Path
import re
import sys
from tempfile import NamedTemporaryFile


ROOT = Path(__file__).resolve().parent
LABELS = {
    "changed": "배포 PDF와 내용 다름 (검토 대상)",
    "review": "원본 또는 지문 확인 필요",
    "missing": "전체 조회에서 찾지 못한 원본",
    "new": "미등록 설치 PDF",
    "same": "배포본과 지문 일치",
    "legacy": "기록 시각 일치, 배포 당시 지문 없음",
    "alternate": "참고 대체본",
    "manual": "Drive ID 없이 별도 관리",
}
ACTION = ("changed", "review", "missing", "new")
DIGESTS = (("sha256Checksum", 64), ("md5Checksum", 32))


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def checked_time(value):
    if not isinstance(value, str):
        return False
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).tzinfo is not None
    except ValueError:
        return False


def validated_files(scan, root):
    if not root or scan.get("drive_root") != root or scan.get("complete") is not True:
        raise ValueError("Drive 루트 또는 전체 조회 완료 증거 없음")
    if scan.get("errors") != [] or scan.get("nextPageToken") or scan.get("incompleteSearch"):
        raise ValueError("실패한 조회 또는 남은 페이지가 있음")
    if not checked_time(scan.get("scanned_at")):
        raise ValueError("조회 시각 또는 시간대 누락")
    files = scan.get("files")
    if not isinstance(files, list) or not files:
        raise ValueError("빈 파일 목록, 폴더 접근 범위 재확인 필요")
    by_id = {}
    for row in files:
        if not isinstance(row, dict) or not all(
            isinstance(value, str) and value.strip() for value in
            (row.get("id"), row.get("mimeType"), row.get("title") or row.get("name"))
        ):
            raise ValueError("파일 ID, 이름 또는 형식 누락")
        if row["id"] in by_id:
            raise ValueError("파일 ID 중복, 스캔을 다시 확인")
        by_id[row["id"]] = row
    return by_id


def pdf_status(file, evidence):
    if file["mimeType"] != "application/pdf":
        return "review"
    comparisons = set()
    for key, size in DIGESTS:
        if file.get(key) is None:
            continue
        value = file[key]
        if not isinstance(value, str) or not re.fullmatch(f"[a-fA-F0-9]{{{size}}}", value):
            return "review"
        comparisons.add(value.lower() == evidence[key])
    if comparisons == {True}:
        return "same"
    if comparisons == {False}:
        return "changed"
    return "review"


def classify(scan, inventory, published):
    tracked = inventory["tracked"]
    files = validated_files(scan, inventory["_meta"]["drive_root"])
    rows = defaultdict(list)
    owners = defaultdict(set)
    for slug, item in tracked.items():
        primary = item.get("drive_file_id")
        if not primary:
            rows["manual"].append(slug)
        for fid in filter(None, [primary, *item.get("alternate_file_ids", [])]):
            owners[fid].add(slug)

    if owners and owners.keys().isdisjoint(files):
        raise ValueError("등록된 원본이 한 건도 보이지 않아 루트와 권한 확인 필요")

    for fid, evidence in published.items():
        if (evidence["guide"] not in owners.get(fid, set())
                or any(not re.fullmatch(f"[a-f0-9]{{{size}}}", evidence.get(key, ""))
                       for key, size in DIGESTS)):
            raise ValueError("배포 지문과 현재 제품 ID 연결을 다시 확인")

    for fid, slugs in owners.items():
        if len(slugs) != 1:
            rows["review"].append(f"{', '.join(sorted(slugs))} / 중복 등록 ID {fid}")
            continue
        slug, = slugs
        item = tracked[slug]
        file = files.get(fid)
        if fid != item.get("drive_file_id") and fid not in published:
            if file:
                rows["alternate"].append(f"{slug} / {fid}")
            continue
        if not file:
            status = "missing"
        elif fid in published:
            status = pdf_status(file, published[fid])
        elif (item.get("drive_title") or "").lower().endswith(".pdf") and file["mimeType"] != "application/pdf":
            status = "review"
        elif checked_time(file.get("modifiedTime")) and file["modifiedTime"] == item.get("last_modified"):
            status = "legacy"
        else:
            status = "review"
        rows[status].append(f"{slug} / {fid}")

    for fid, file in files.items():
        name = file.get("title") or file.get("name")
        if fid not in owners and file["mimeType"] == "application/pdf":
            if any(k in name for k in ("조립", "부품도", "설치", "주의사항")):
                rows["new"].append(f"{name} / {fid}")
    return rows


def write_report(path, text):
    with NamedTemporaryFile("w", encoding="utf-8", dir=path.parent, delete=False) as tmp:
        name = Path(tmp.name)
        try:
            tmp.write(text)
        except Exception:
            tmp.close()
            name.unlink(missing_ok=True)
            raise
    try:
        name.replace(path)
    finally:
        name.unlink(missing_ok=True)


def main(argv=None, root=ROOT):
    parser = argparse.ArgumentParser()
    parser.add_argument("--scan", required=True, type=Path)
    parser.add_argument("--apply", action="store_true", help="기존 호출 호환. 배포 지문은 실제 발행 단계에서 갱신")
    args = parser.parse_args(argv)
    report = root / "_change_report.md"
    try:
        scan = read_json(args.scan)
        inv = read_json(root / "_inventory.json")
        published = read_json(root / "_published_sources.json")
        rows = classify(scan, inv, published)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        summary = f"조회 불완전. 작업 보류 ({exc})"
        write_report(report, f"# 주간 설치가이드 점검\n\n{summary}\n")
        print(summary)
        return 2
    lines = ["# 주간 설치가이드 점검", "", f"조회 {scan['scanned_at']}", f"추적 가이드 {len(inv['tracked'])}개", ""]
    for key, label in LABELS.items():
        entries = sorted(rows[key])
        lines += [f"## {label} ({len(entries)})", ""]
        lines += [f"- {entry}" for entry in entries] + [""]
    write_report(report, "\n".join(lines))
    print(" / ".join(f"{LABELS[key]} {len(rows[key])}" for key in LABELS))
    if args.apply:
        print("점검 보고서를 작성했습니다. 배포 기준 지문은 발행 결과를 대조한 후 별도로 갱신합니다.")
    return 1 if any(rows[key] for key in ACTION) else 0


if __name__ == "__main__":
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    sys.exit(main())
