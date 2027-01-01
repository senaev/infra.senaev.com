"""Discover service images and charts affected since the last successful deployment."""
import json
import re
import subprocess
import sys
from pathlib import Path

from utils_imports import find_rebuild_reasons, read_sources

PIPELINE_FILES = {
    ".github/workflows/deploy.yml", ".github/workflows/build-service.yml",
    ".github/deploy-config.json", "scripts/deployment_plan.py", "scripts/utils_imports.py",
}
SHARED_CHART_FILES = {
    "provisioning/helm/global-values.yaml",
    "provisioning/helm/shared-templates/_internal-mtls.tpl",
    "provisioning/control-plane/upgrade-namespace.sh",
    "provisioning/control-plane/deploy-charts.sh",
    "scripts/ci-deploy.sh",
}


def identifier(value):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", value):
        raise ValueError(f"Invalid deployment identifier: {value}")
    return value


def uses_local_utils(root, service):
    package = root / service / "package.json"
    if not package.exists():
        return False
    utils_spec = json.loads(package.read_text()).get("dependencies", {}).get("senaev-utils", "")
    if not utils_spec.startswith(("file:", "./", "../", "/")):
        return False
    utils_path = package.parent / utils_spec.removeprefix("file:")
    return utils_path.resolve() == (root / "senaev-utils").resolve()


def plan(root, changed, repository):
    config_file = root / ".github/deploy-config.json"
    config = json.loads(config_file.read_text()) if config_file.exists() else {"services": {}}
    chart_options = config.get("charts", {})
    helm_root = root / "provisioning/helm"
    charts = {}
    for pattern in ["*/Chart.yaml", "*/*/Chart.yaml"]:
        for chart_file in helm_root.glob(pattern):
            path = chart_file.parent.relative_to(helm_root)
            for part in path.parts:
                identifier(part)
            namespace = chart_options.get(str(path), {}).get("namespace", path.parts[0])
            charts[str(path)] = identifier(namespace)
    unknown_charts = set(chart_options) - set(charts)
    if unknown_charts:
        raise ValueError(f"deploy-config.json references missing charts: {sorted(unknown_charts)}")
    full = changed is None or bool(set(changed) & PIPELINE_FILES)
    selected_charts = set(charts) if full or bool(set(changed or []) & SHARED_CHART_FILES) else {
        name for name in charts if any(p.startswith(f"provisioning/helm/{name}/") for p in changed)
    }
    dockerfiles = sorted(root.glob("*/Dockerfile"))
    utils_reasons = {}
    if not full:
        names = [dockerfile.parent.name for dockerfile in dockerfiles]
        services = {name: read_sources(root, name) for name in names if uses_local_utils(root, name)}
        utils_reasons = find_rebuild_reasons(
            changed=changed, services=services, utils_sources=read_sources(root, "senaev-utils"))
        for name, reason in utils_reasons.items():
            print(f"{name} uses changed senaev-utils: {reason}", file=sys.stderr)
    builds = []
    for dockerfile in dockerfiles:
        name = identifier(dockerfile.parent.name)
        options = config["services"].get(name, {})
        chart = options.get("chart", "senaev-com")
        if chart not in charts:
            raise ValueError(f"Service {name} references missing chart {chart}")
        paths = [f"{name}/", *options.get("paths", [])]
        selected = full or name in utils_reasons
        if not selected and not any(p == ".dockerignore" or any(p.startswith(prefix) for prefix in paths) for p in changed):
            continue
        image = options.get("repository", f"ghcr.io/{repository.split('/')[0].lower()}/{name}")
        if not re.fullmatch(r"ghcr\.io/[a-z0-9._/-]+", image):
            raise ValueError(f"Invalid image repository: {image}")
        context = options.get("context", ".")
        if context != "." and context != name:
            raise ValueError(f"Service {name} context must be '.' or its service directory")
        builds.append({"name": name, "context": context, "dockerfile": f"{name}/Dockerfile", "repository": image})
        selected_charts.add(chart)
    # Serialize releases sharing a namespace. vm-operator sorts before vm-stack.
    namespaces = {}
    for path in sorted(selected_charts):
        namespaces.setdefault(charts[path], []).append(path)
    return {
        "builds": builds,
        "charts": [{"namespace": namespace, "charts": paths} for namespace, paths in sorted(namespaces.items())],
    }


def main():
    base, repository = sys.argv[1:]
    changed = None
    if base and subprocess.run(["git", "cat-file", "-e", f"{base}^{{commit}}"], capture_output=True).returncode == 0:
        changed = subprocess.check_output(["git", "diff", "--no-renames", "--name-only", "-z", base, "HEAD"]).decode().split("\0")[:-1]
    print(json.dumps(plan(Path.cwd(), changed, repository), separators=(",", ":")))


if __name__ == "__main__":
    main()
