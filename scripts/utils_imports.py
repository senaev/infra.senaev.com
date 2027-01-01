"""Decide whether a service uses the changed files of senaev-utils, by following its imports.

An unclear case means a rebuild: a service must never keep old library code without a notice.
"""
import os
import posixpath
import re

UTILS = "senaev-utils/"
UTILS_SOURCE = "senaev-utils/src/"
CODE_SUFFIXES = (".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs")
IMPORT = re.compile(r"""(?:\bfrom|\bimport|\bimport\s*\(|\brequire\s*\()\s*['"]([^'"\n]+)['"]""")
COMPUTED_IMPORT = re.compile(r"""\bimport\s*\(\s*[^'"\s)]""")


def is_test_file(path):
    return ".test." in path or ".test-util." in path


def is_code(path):
    return path.endswith(CODE_SUFFIXES) and not is_test_file(path)


def read_sources(root, package):
    """Return the text of each file of a package by its path from the repository root."""
    sources = {}
    for folder, folders, names in os.walk(root / package):
        folders[:] = [name for name in folders if name not in {"node_modules", ".next", "public"}]
        for name in names:
            path = os.path.relpath(os.path.join(folder, name), root)
            if is_code(path):
                with open(root / path, encoding="utf-8") as source:
                    sources[path] = source.read()
            else:
                sources[path] = ""
    return sources


def resolve(*, importer, specifier, sources):
    """Return the library file of an import, or None when the import is not of the library.

    Raises LookupError for a library import that matches no file.
    """
    if specifier.startswith("."):
        target = posixpath.normpath(posixpath.join(posixpath.dirname(importer), specifier))
    else:
        target = specifier
    if not target.startswith(UTILS):
        return None
    stem = re.sub(r"\.([cm]?)js$", r".\1ts", target)
    candidates = [target, stem, *(target + suffix for suffix in CODE_SUFFIXES),
                  *(f"{target}/index{suffix}" for suffix in CODE_SUFFIXES)]
    for candidate in candidates:
        if candidate in sources:
            return candidate
    raise LookupError(f"{importer} imports {specifier}, which is not found")


def find_used_files(service_sources, utils_sources):
    """Return each library file that a service reaches, with the file that imports it."""
    sources = {**service_sources, **utils_sources}
    importers = {}
    queue = [path for path in service_sources if is_code(path)]
    while queue:
        importer = queue.pop()
        if COMPUTED_IMPORT.search(sources[importer]):
            raise LookupError(f"{importer} has an import with a computed path")
        for specifier in IMPORT.findall(sources[importer]):
            used = resolve(importer=importer, specifier=specifier, sources=utils_sources)
            if used is None or used in importers:
                continue
            importers[used] = importer
            if is_code(used):
                queue.append(used)
    return importers


def find_rebuild_reasons(*, changed, services, utils_sources):
    """Return why each service needs a rebuild after the changes of the library.

    `services` maps the name of a service to its sources. Services without a reason are left out.
    A deleted file needs no rule: the file that imported it had to change too.
    """
    # The images contain only these files of the library.
    manifests = [path for path in changed if path in {UTILS + "package.json", UTILS + "package-lock.json"}]
    if manifests:
        return {name: f"{manifests[0]} changed" for name in services}
    changed = sorted(path for path in changed
                     if path.startswith(UTILS_SOURCE) and not is_test_file(path) and not path.endswith(".md"))
    if not changed:
        return {}

    reasons = {}
    used_by_any = set()
    for name, service_sources in services.items():
        try:
            importers = find_used_files(service_sources, utils_sources)
        except LookupError as error:
            reasons[name] = str(error)
            continue
        used_by_any.update(importers)
        used = next((path for path in changed if path in importers), None)
        if used is not None:
            reasons[name] = f"{used}, imported by {importers[used]}"

    # Code can read such a file from the disk, which the imports do not show.
    unexplained = next((path for path in changed if not is_code(path) and path not in used_by_any), None)
    if unexplained is not None:
        for name in services:
            reasons.setdefault(name, f"{unexplained} is not code and no service imports it")
    return reasons
