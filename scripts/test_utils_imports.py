import unittest

from utils_imports import find_rebuild_reasons

UTILS_SOURCES = {
    "senaev-utils/src/a.ts": "export const a = 1;",
    "senaev-utils/src/b.ts": "import {\n    a,\n} from './a';\nexport const b = a;",
    "senaev-utils/src/folder/index.ts": "export * from '../b';",
    "senaev-utils/src/unused.ts": "export const unused = 1;",
    "senaev-utils/src/data.json": "",
    "senaev-utils/src/readsData.ts": "import data from './data.json';",
}
SERVICES = {
    "direct": {"direct/src/main.ts": "import { a } from 'senaev-utils/src/a';"},
    "indirect": {"indirect/src/main.ts": "const { b } = await import('senaev-utils/src/folder');"},
    "json": {"json/src/main.ts": "import 'senaev-utils/src/readsData';"},
    "none": {"none/src/main.ts": "import { join } from 'node:path';\nimport { c } from './c';"},
}


def rebuilt(changed, services=SERVICES):
    return set(find_rebuild_reasons(changed=changed, services=services, utils_sources=UTILS_SOURCES))


class FindRebuildReasonsTest(unittest.TestCase):
    def test_follows_direct_and_indirect_imports(self):
        self.assertEqual(rebuilt(["senaev-utils/src/a.ts"]), {"direct", "indirect"})
        self.assertEqual(rebuilt(["senaev-utils/src/b.ts"]), {"indirect"})

    def test_names_the_importer_in_the_reason(self):
        reasons = find_rebuild_reasons(
            changed=["senaev-utils/src/a.ts"], services=SERVICES, utils_sources=UTILS_SOURCES)
        self.assertEqual(reasons["indirect"], "senaev-utils/src/a.ts, imported by senaev-utils/src/b.ts")

    def test_ignores_files_that_no_service_uses(self):
        self.assertEqual(rebuilt([
            "senaev-utils/src/unused.ts", "senaev-utils/src/a.test.ts", "senaev-utils/src/a.test-util.ts",
            "senaev-utils/src/README.md", "senaev-utils/tsconfig.json", "none/src/main.ts",
        ]), set())

    def test_dependencies_rebuild_every_service(self):
        self.assertEqual(rebuilt(["senaev-utils/package-lock.json"]), set(SERVICES))

    def test_imported_data_rebuilds_its_users(self):
        self.assertEqual(rebuilt(["senaev-utils/src/data.json"]), {"json"})

    def test_data_that_nobody_imports_rebuilds_every_service(self):
        self.assertEqual(rebuilt(["senaev-utils/src/template.html"]), set(SERVICES))

    def test_unclear_imports_rebuild_the_service_on_any_change(self):
        services = {
            "missing": {"missing/main.ts": "import 'senaev-utils/src/missing';"},
            "computed": {"computed/main.ts": "await import(path);"},
            "clear": {"clear/main.ts": "import 'senaev-utils/src/a';"},
        }
        self.assertEqual(rebuilt(["senaev-utils/src/unused.ts"], services), {"missing", "computed"})

    def test_ignores_imports_in_tests_of_the_service(self):
        services = {"service": {"service/main.test.ts": "import 'senaev-utils/src/a';"}}
        self.assertEqual(rebuilt(["senaev-utils/src/a.ts"], services), set())


if __name__ == "__main__":
    unittest.main()
