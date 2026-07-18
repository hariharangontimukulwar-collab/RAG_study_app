import re


def parse_exam_paper_params(query):
    number_words = {
        "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
        "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    }

    def number(value):
        return int(value) if value.isdigit() else number_words[value.lower()]

    params = {
        "paper_count": 5,
        "questions_per_paper": 5,
        "marks_per_question": 10,
        "difficulty": {"easy": 2, "medium": 2, "hard": 1},
    }
    match = re.search(r"(\d+)\s*(?:question\s+paper|papers?|sets?|exams?)", query, re.I)
    if match:
        params["paper_count"] = int(match.group(1))
    match = re.search(r"(\d+)\s*(?:questions?|qs?|problems?)", query, re.I)
    if match:
        params["questions_per_paper"] = int(match.group(1))
    match = re.search(r"(\d+)\s*marks?", query, re.I)
    if match:
        params["marks_per_question"] = int(match.group(1))
    section_matches = re.findall(
        r"(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s+"
        r"(one|two|three|four|five|six|seven|eight|nine|ten|\d+)\s*marks?\s*(?:questions?)?",
        query,
        re.I,
    )
    if section_matches:
        all_level = re.search(r"all\s+(easy|medium|hard)", query, re.I)
        medium_hard = bool(re.search(r"one\s+medium\s+and\s+one\s+hard\s+in\s+each\s+section", query, re.I))
        sections = []
        for count_word, marks_word in section_matches:
            count, marks = number(count_word), number(marks_word)
            if all_level:
                levels = [all_level.group(1).lower()] * count
            elif medium_hard:
                levels = (["medium", "hard"] + ["easy", "medium", "hard"] * count)[:count]
            else:
                order = ["easy", "medium", "hard"] if marks >= 10 else ["medium", "easy", "hard"]
                levels = [order[index % 3] for index in range(count)]
            sections.append({"count": count, "marks": marks, "difficulties": levels})
        params["sections"] = sections
        params["questions_per_paper"] = sum(item["count"] for item in sections)
    duration = re.search(r"(?:time|duration)\s*(?:is\s*)?(\d+)\s*minutes?", query, re.I)
    if duration:
        params["time_minutes"] = int(duration.group(1))
    match = re.search(r"all\s+(easy|medium|hard)", query, re.I)
    if match:
        params["difficulty"] = {"easy": 0, "medium": 0, "hard": 0}
        params["difficulty"][match.group(1).lower()] = params["questions_per_paper"]
    match = re.search(r"(\d+)\s*easy.*?(\d+)\s*medium.*?(\d+)\s*hard", query, re.I)
    if match:
        values = list(map(int, match.groups()))
        params["difficulty"] = dict(zip(("easy", "medium", "hard"), values))
        params["questions_per_paper"] = sum(values)
    return params


def generate_exam_paper_prompt(query, context, params):
    count = params["questions_per_paper"]
    marks = params["marks_per_question"]
    if params.get("sections"):
        total_marks = sum(section["count"] * section["marks"] for section in params["sections"])
        template, number = [], 1
        for section in params["sections"]:
            for difficulty in section["difficulties"]:
                template.append(
                    f"**Question {number} ({difficulty.title()} - {section['marks']} marks)**\n"
                    "[Question text here]"
                )
                number += 1
        return f"""You are an expert exam paper creator. Generate exactly {params['paper_count']} complete examination papers based STRICTLY on the study material.
Each paper must contain exactly {count} questions and total {total_marks} marks. Time: {params.get('time_minutes', 90)} minutes.
Follow every difficulty and mark value in this exact template; do not alter or mix them:
{chr(10).join(template)}

Context:
{context}

User request:
{query}"""
    distribution = ", ".join(f"{value} {key.title()}" for key, value in params["difficulty"].items() if value)
    template = []
    number = 1
    for difficulty, amount in params["difficulty"].items():
        for _ in range(amount):
            template.append(f"**Question {number} ({difficulty.title()} - {marks} marks)**\n[Question text here]")
            number += 1
    return f"""You are an expert exam paper creator. Generate exactly {params['paper_count']} complete examination papers based STRICTLY on the study material.
Each paper must have exactly {count} questions, {marks} marks each, with this difficulty distribution: {distribution}.
Questions must be clear, academically rigorous, diverse, and based only on the context.

Use this exact question format:
{chr(10).join(template)}

Context:
{context}

User request:
{query}"""


def build_prompt(tool, query, context, memory="", comparison_context=""):
    prefix = f"Recent conversation:\n{memory}\n\n" if memory else ""
    if tool == "summarizer":
        task = "Summarize strictly from the context. Be concise and include examples where useful."
    elif tool == "mcq_generator":
        task = "Generate MCQs with four options, the correct answer, and an explanation."
    elif tool == "notes_maker":
        task = "Create concise notes with side headings and short paragraphs, strictly from context."
    elif tool == "exam_prep_agent":
        task = "Prepare a study plan and revision notes strictly from context."
    elif tool == "concept_explainer":
        task = "Explain the requested concept simply, using only the context."
    elif tool == "exam_paper_generator":
        return prefix + generate_exam_paper_prompt(query, context, parse_exam_paper_params(query))
    elif tool in {"flashcard_generator", "flashcards"}:
        task = "Create atomic study flashcards as Question/Answer pairs. Cover key facts and concepts without inventing information."
    elif tool in {"document_comparison", "compare_documents"}:
        task = (
            "Compare the supplied documents. Identify agreements, contradictions, unique topics, "
            "and material omissions. Cite the document and location for every claim."
        )
        context = f"Primary context:\n{context}\n\nComparison context:\n{comparison_context}"
    elif tool == "ai_chat":
        task = "Answer helpfully and accurately. Use relevant context, but general knowledge is allowed."
    else:
        task = "Answer using only the provided context. Say when the context does not support an answer."
    return f"{prefix}{task}\n\nContext:\n{context}\n\nUser request:\n{query}"

