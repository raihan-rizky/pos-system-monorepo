"""Verify the production CI artifact and produce an image build context."""

import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import tarfile

from release_policy import ReleaseError, extract_runtime, validate_metadata


def file_hash(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prepare(input_dir, context):
    commit = os.environ["POS_PROD_CI_SHA"]
    release_id = f'{os.environ["GITHUB_RUN_ID"]}-{os.environ["GITHUB_RUN_ATTEMPT"]}'
    if not re.fullmatch(r"[0-9]+-[0-9]+", release_id):
        raise ReleaseError("Identitas image produksi tidak valid")
    if not re.fullmatch(r"[a-f0-9]{40}", commit):
        raise ReleaseError("SHA build produksi tidak valid")
    archive = input_dir / f"pos-web-runtime-{commit}.tar.gz"
    metadata_file = input_dir / "metadata.json"
    expected_sums = {
        f"{file_hash(path)}  {path.name}" for path in (archive, metadata_file)
    }
    sums = (input_dir / "sha256sums.txt").read_text(encoding="utf-8").splitlines()
    if len(sums) != len(expected_sums) or set(sums) != expected_sums:
        raise ReleaseError("Checksum artefak produksi tidak sesuai")

    metadata = json.loads(metadata_file.read_text(encoding="utf-8"))
    validate_metadata(metadata, "prod", {
        "publicAuthUrl": os.environ["POS_COOLIFY_AUTH_URL"],
        "publicAnonKeySha256": hashlib.sha256(os.environ["POS_COOLIFY_ANON_KEY"].encode()).hexdigest(),
        "publicR2BaseUrl": os.environ["POS_COOLIFY_R2_URL"],
        "schemaSha256": metadata.get("schemaSha256"),
    }, {"head_sha": commit, "id": os.environ["POS_PROD_CI_RUN"]})
    if metadata.get("requestedRef") != "refs/heads/main":
        raise ReleaseError("Ref artefak produksi tidak sesuai")

    with tarfile.open(archive, "r:gz") as tar:
        for member in tar.getmembers():
            name = PurePosixPath(member.name).name.lower()
            if name == ".env" or name.startswith(".env.") or name.endswith(".env"):
                raise ReleaseError("Artefak runtime memuat file environment")
    if context.exists() and any(context.iterdir()):
        raise ReleaseError("Konteks image harus kosong")
    extract_runtime(archive, context)
    runtime = context / "runtime"
    for name in ("apps/web/node_modules/next/dist/bin/next",
                 "packages/product-import-worker/src/index.ts",
                 "packages/db/node_modules/@prisma/client/package.json"):
        if not (runtime / name).is_file():
            raise ReleaseError("Entrypoint runtime belum lengkap")
    build_id = (runtime / "apps/web/.next/BUILD_ID").read_text(encoding="utf-8").strip()
    if (build_id != metadata["buildId"]
            or file_hash(runtime / "packages/db/prisma/schema.prisma") != metadata["schemaSha256"]):
        raise ReleaseError("Build ID atau schema runtime tidak sesuai")
    public = runtime / "apps/web/public/.well-known"
    public.mkdir(parents=True, exist_ok=True)
    (public / "pos-prod-release.json").write_text(
        json.dumps({"commit": commit, "build_id": build_id, "release_id": release_id}) + "\n", encoding="utf-8"
    )


if __name__ == "__main__":
    try:
        prepare(Path(sys.argv[1]), Path(sys.argv[2]))
    except (KeyError, IndexError, OSError, ValueError, tarfile.TarError, ReleaseError) as error:
        print(str(error) if isinstance(error, ReleaseError) else "Persiapan runtime Coolify gagal", file=sys.stderr)
        sys.exit(1)
