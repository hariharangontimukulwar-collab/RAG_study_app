from io import BytesIO

from loaders import Section, chunk_sections, validate_signature, validate_type
from prompts import build_prompt, parse_exam_paper_params
from retrieval import cosine


def test_validate_pdf_type_and_signature():
    extension, mime = validate_type("notes.pdf", "application/pdf")
    assert extension == ".pdf"
    assert mime == "application/pdf"
    validate_signature(BytesIO(b"%PDF-1.4 fake"), ".pdf")


def test_chunk_sections_overlap():
    sections = [Section("word " * 80, {"page": 1, "kind": "page"})]
    pieces = chunk_sections(sections, chunk_size=40, overlap=10)
    assert pieces
    assert pieces[0][1]["page"] == 1


def test_exam_params_and_flashcard_prompt():
    params = parse_exam_paper_params("Create 2 papers with 4 questions each, 5 marks")
    assert params["paper_count"] == 2
    assert params["questions_per_paper"] == 4
    prompt = build_prompt("flashcard_generator", "Make cards", "DNA is in cells")
    assert "flashcards" in prompt.lower()


def test_cosine_similarity():
    a = [1.0, 0.0, 0.0]
    b = [1.0, 0.0, 0.0]
    assert cosine(a, b) > 0.99
