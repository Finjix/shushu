"""Validate deployment assets and archived originals without modifying files."""
import base64
import io
import re
import unittest
from zipfile import ZipFile
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

import subprocess


def dimensions(path):
    import json
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height", "-of", "json", str(path)],
        check=True, capture_output=True,
    )
    return json.loads(result.stdout)["streams"][0]


def pixels(path):
    return subprocess.run(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path),
         "-map", "0:v:0", "-frames:v", "1", "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"],
        check=True, capture_output=True,
    ).stdout

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
# Originals deployed as-is because the WebP came out larger than the source.
DEPLOYED_ORIGINALS = {
    "about/avatar.jpg",
    "case01/marketing-popup.png",
    "case03/拉网捕鱼-试玩-poster-360x780.jpeg",
    # Fragments identify files inside the playable resource archive.
    "case03/拉网捕鱼-data.js#assets/cc0/snow006/Snow006_2K-JPG_NormalGL.jpg",
    "case03/拉网捕鱼-data.js#assets/cc0/snow006/Snow006_2K-JPG_Roughness.jpg",
    "case03/拉网捕鱼-data.js#assets/gof_hero/3d_people_exhibit__normal.png",
    "case03/拉网捕鱼-data.js#assets/gof_hero/3d_people_exhibit_buster_A_diffuse.png",
    "case03/拉网捕鱼-data.js#assets/gof_hero/3d_people_exhibit_buster_A_diffuse_zise.png",
    "case03/拉网捕鱼-data.js#assets/tex_gof/Fire_037_tex.png",
}
ORIGINAL_EXTENSIONS = {".png", ".jpg", ".jpeg", ".gif", ".bmp", ".tif", ".tiff"}


class AssetReferences(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        for key, value in attrs:
            if key in {"src", "data-src", "data-full", "poster", "data-poster", "href"} and value and value.startswith("/"):
                self.urls.append(value)


class AssetTests(unittest.TestCase):
    def test_html_local_references_exist(self):
        for html in PUBLIC.rglob("*.html"):
            parser = AssetReferences()
            parser.feed(html.read_text(encoding="utf-8"))
            for url in parser.urls:
                with self.subTest(html=html, url=url):
                    self.assertTrue((PUBLIC / unquote(urlsplit(url).path).lstrip("/")).is_file())

    def test_no_original_rasters_deployed(self):
        originals = {entry for entry in DEPLOYED_ORIGINALS if "#" not in entry}
        deployed = {path.relative_to(PUBLIC / "asset").as_posix() for path in PUBLIC.rglob("*") if path.suffix.lower() in ORIGINAL_EXTENSIONS}
        self.assertEqual(deployed, originals)
        for relative in originals:
            with self.subTest(asset=relative):
                self.assertEqual((PUBLIC / "asset" / relative).read_bytes(), (ROOT / "original-assets" / relative).read_bytes())

    def test_playable_original_textures_match_the_archived_game(self):
        relative = "case03/拉网捕鱼-data.js"
        deployed = (PUBLIC / "asset" / relative).read_text(encoding="utf-8")
        original = (ROOT / "original-assets" / "case03/拉网捕鱼-试玩.html").read_text(encoding="utf-8")
        packed = re.fullmatch(r'window\.__fishingCore = "([^"]+)";\n', deployed)[1]
        embedded = re.search(r'<script type="application/octet-stream" id="__z">([^<]+)</script>', original)[1]
        with ZipFile(io.BytesIO(base64.b64decode(packed))) as package, ZipFile(io.BytesIO(base64.b64decode(embedded))) as source:
            originals = {name for name in package.namelist() if Path(name).suffix.lower() in ORIGINAL_EXTENSIONS}
            self.assertEqual(
                {relative + "#" + name for name in originals},
                {entry for entry in DEPLOYED_ORIGINALS if "#" in entry},
            )
            for name in originals:
                with self.subTest(asset=name):
                    self.assertEqual(package.read(name), source.read(name))

    def test_webp_dimensions_alpha_and_lossy_encoding(self):
        for path in (PUBLIC / "asset").rglob("*.webp"):
            relative = path.relative_to(PUBLIC / "asset")
            matches = list((ROOT / "original-assets" / relative.parent).glob(relative.stem + ".*"))
            with self.subTest(asset=relative):
                self.assertEqual(len(matches), 1, "Each WebP must have one archived original")
                self.assertEqual(dimensions(path), dimensions(matches[0]))
                converted, original = pixels(path), pixels(matches[0])
                self.assertEqual(len(converted), len(original))
                self.assertEqual(converted[3::4], original[3::4])
                self.assertIn(b"VP8 ", path.read_bytes(), "Expected lossy WebP")

    def test_video_originals_are_archived(self):
        for path in (PUBLIC / "asset").rglob("*"):
            if path.suffix.lower() not in {".mp4", ".webm"}:
                continue
            relative = path.relative_to(PUBLIC / "asset")
            with self.subTest(asset=relative):
                # Transcoded videos are named "<stem>-vp9-<W>x<H>.webm"; the original keeps "<stem>".
                match = re.fullmatch(r"(.+)-vp9-(\d+)x(\d+)", path.stem)
                if match:
                    stem, width, height = match.group(1), int(match.group(2)), int(match.group(3))
                    self.assertEqual(dimensions(path), {"width": width, "height": height})
                else:
                    stem = path.stem
                matches = [
                    item for item in (ROOT / "original-assets" / relative.parent).glob(stem + ".*")
                    if item.suffix.lower() in {".mp4", ".mov", ".webm", ".gif"}
                ]
                self.assertEqual(len(matches), 1, "Each video must have one archived original")
                if not match:
                    self.assertEqual(path.read_bytes(), matches[0].read_bytes())


if __name__ == "__main__":
    unittest.main()
