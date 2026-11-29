"""Regression tests for OG metadata extraction from CMS project registries."""
import importlib.util
import unittest
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "scripts" / "generate-og-images.py"
SPEC = importlib.util.spec_from_file_location("generate_og_images", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


class ProjectAssetsParsingTests(unittest.TestCase):
    def test_unquoted_javascript_object_keys(self):
        source = '''
        export const GALLERY = {
          projects: [{
            id: "archive-01",
            share: {
              image: "/og/archive-01.jpg",
              imageSource: "/thumbs/IMG_5755 (2).webp"
            }
          }]
        };
        '''
        self.assertEqual(
            MODULE.project_assets_from_source(source),
            [("archive-01", "/og/archive-01.jpg", "/thumbs/IMG_5755 (2).webp")],
        )

    def test_json_quoted_keys_from_content_studio(self):
        source = '''
        export const GALLERY = {
          "projects": [
            {
              "id": "archive-01",
              "share": {
                "image": "/og/archive-01.jpg",
                "imageSource": "/thumbs/IMG_5755 (2).webp"
              }
            },
            {
              "id": "videos-01",
              "share": {
                "image": "/og/videos-01.jpg",
                "imageSource": "/videos/posters/008.END_1.webp"
              }
            }
          ]
        };
        '''
        self.assertEqual(
            MODULE.project_assets_from_source(source),
            [
                ("archive-01", "/og/archive-01.jpg", "/thumbs/IMG_5755 (2).webp"),
                ("videos-01", "/og/videos-01.jpg", "/videos/posters/008.END_1.webp"),
            ],
        )

    def test_single_quoted_object_keys(self):
        source = '''
        export const GALLERY = {
          projects: [{
            'id': "motion-01",
            'share': {
              'image': "/og/motion-01.jpg",
              'imageSource': "/posters/motion.webp"
            }
          }]
        };
        '''
        self.assertEqual(
            MODULE.project_assets_from_source(source),
            [("motion-01", "/og/motion-01.jpg", "/posters/motion.webp")],
        )

    def test_missing_share_metadata_fails_clearly(self):
        with self.assertRaisesRegex(
            RuntimeError, "No project share image/imageSource entries found"
        ):
            MODULE.project_assets_from_source('export const GALLERY = { projects: [] };')


if __name__ == "__main__":
    unittest.main()
