import csv
import html
import mimetypes
import re
from dataclasses import dataclass
from pathlib import Path

from bs4 import BeautifulSoup


ALLOWED_EXTENSIONS = {
    ".pdf", ".docx", ".pptx", ".xlsx", ".txt", ".md", ".html", ".htm",
    ".csv", ".png", ".jpg", ".jpeg", ".tiff", ".bmp", ".webp", ".epub",
}
MIME_BY_EXTENSION = {
    ".pdf": {"application/pdf"},
    ".docx": {"application/vnd.openxmlformats-officedocument.wordprocessingml.document"},
    ".pptx": {"application/vnd.openxmlformats-officedocument.presentationml.presentation"},
    ".xlsx": {"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
}


@dataclass
class Section:
    text: str
    metadata: dict


def validate_type(filename, supplied_mime):
    extension = Path(filename).suffix.lower()
    if extension not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Unsupported file type: {extension or 'none'}")
    expected = MIME_BY_EXTENSION.get(extension)
    if expected and supplied_mime and supplied_mime not in expected and supplied_mime != "application/octet-stream":
        raise ValueError("File extension and MIME type do not match")
    return extension, supplied_mime or mimetypes.guess_type(filename)[0] or "application/octet-stream"


def validate_signature(stream, extension):
    stream.seek(0)
    header = stream.read(16)
    stream.seek(0)
    signatures = {
        ".pdf": (b"%PDF-",),
        ".png": (b"\x89PNG\r\n\x1a\n",),
        ".jpg": (b"\xff\xd8\xff",),
        ".jpeg": (b"\xff\xd8\xff",),
        ".tiff": (b"II*\x00", b"MM\x00*"),
        ".bmp": (b"BM",),
        ".webp": (b"RIFF",),
        ".docx": (b"PK\x03\x04",),
        ".pptx": (b"PK\x03\x04",),
        ".xlsx": (b"PK\x03\x04",),
        ".epub": (b"PK\x03\x04",),
    }
    expected = signatures.get(extension)
    if expected and not any(header.startswith(value) for value in expected):
        raise ValueError("File contents do not match the declared extension")


def _ocr_image(path):
    try:
        import pytesseract
        from PIL import Image

        return pytesseract.image_to_string(Image.open(path))
    except Exception:
        return ""


def _pdf(path):
    sections = []
    try:
        import fitz

        doc = fitz.open(path)
        for index, page in enumerate(doc):
            text = page.get_text("text").strip()
            ocr_used = False
            if not text:
                try:
                    import pytesseract
                    from PIL import Image

                    pix = page.get_pixmap(matrix=fitz.Matrix(2, 2))
                    text = pytesseract.image_to_string(Image.frombytes("RGB", [pix.width, pix.height], pix.samples))
                    ocr_used = bool(text.strip())
                except Exception:
                    pass
            sections.append(Section(text, {"page": index + 1, "kind": "page", "ocr": ocr_used}))
        return sections
    except ImportError as exc:
        raise RuntimeError("PyMuPDF is required to load PDF files") from exc


def _docx(path):
    from docx import Document

    result = []
    for index, paragraph in enumerate(Document(path).paragraphs):
        if paragraph.text.strip():
            result.append(Section(paragraph.text, {"paragraph": index + 1, "kind": "paragraph", "style": paragraph.style.name}))
    return result


def _pptx(path):
    from pptx import Presentation

    result = []
    for slide_no, slide in enumerate(Presentation(path).slides, 1):
        text = "\n".join(shape.text for shape in slide.shapes if hasattr(shape, "text") and shape.text.strip())
        if text:
            result.append(Section(text, {"slide": slide_no, "kind": "slide"}))
    return result


def _xlsx(path):
    from openpyxl import load_workbook

    result = []
    workbook = load_workbook(path, read_only=True, data_only=True)
    for sheet in workbook:
        for row_no, row in enumerate(sheet.iter_rows(values_only=True), 1):
            values = [str(value) for value in row if value is not None]
            if values:
                result.append(Section(" | ".join(values), {"sheet": sheet.title, "row": row_no, "kind": "row"}))
    return result


def _epub(path):
    from ebooklib import ITEM_DOCUMENT, epub

    result = []
    book = epub.read_epub(path)
    for index, item in enumerate(book.get_items_of_type(ITEM_DOCUMENT), 1):
        text = BeautifulSoup(item.get_content(), "html.parser").get_text("\n", strip=True)
        if text:
            result.append(Section(text, {"chapter": index, "name": item.get_name(), "kind": "chapter"}))
    return result


def load_document(path, extension):
    path = Path(path)
    if extension == ".pdf":
        return _pdf(path)
    if extension == ".docx":
        return _docx(path)
    if extension == ".pptx":
        return _pptx(path)
    if extension == ".xlsx":
        return _xlsx(path)
    if extension == ".epub":
        return _epub(path)
    if extension in {".png", ".jpg", ".jpeg", ".tiff", ".bmp", ".webp"}:
        return [Section(_ocr_image(path), {"kind": "image", "ocr": True})]
    text = path.read_text(encoding="utf-8", errors="replace")
    if extension in {".html", ".htm"}:
        text = BeautifulSoup(text, "html.parser").get_text("\n", strip=True)
    if extension == ".csv":
        rows = list(csv.reader(text.splitlines()))
        return [Section(" | ".join(row), {"row": i, "kind": "row"}) for i, row in enumerate(rows, 1)]
    return [Section(html.unescape(text), {"kind": "markdown" if extension == ".md" else "text"})]


def chunk_sections(sections, chunk_size=1000, overlap=150):
    chunks = []
    for section in sections:
        clean = re.sub(r"\s+", " ", section.text).strip()
        start = 0
        while clean and start < len(clean):
            end = min(len(clean), start + chunk_size)
            if end < len(clean):
                boundary = clean.rfind(" ", start + chunk_size // 2, end)
                if boundary > start:
                    end = boundary
            chunks.append((clean[start:end], {**section.metadata, "char_start": start, "char_end": end}))
            if end >= len(clean):
                break
            start = max(start + 1, end - overlap)
    return chunks

