import hashlib
import math
import re
from collections import Counter

from flask import current_app

from models import Chunk, Document


_embedder = None
_reranker = None


def _hash_embedding(text, dimensions=384):
    vector = [0.0] * dimensions
    for token in re.findall(r"\w+", text.lower()):
        digest = hashlib.sha256(token.encode()).digest()
        index = int.from_bytes(digest[:4], "big") % dimensions
        vector[index] += -1.0 if digest[4] & 1 else 1.0
    magnitude = math.sqrt(sum(value * value for value in vector)) or 1.0
    return [value / magnitude for value in vector]


def embed(texts):
    global _embedder
    if current_app.config.get("EMBEDDINGS_BACKEND", "hash") != "sentence-transformers":
        return [_hash_embedding(text) for text in texts]
    if _embedder is None:
        try:
            from sentence_transformers import SentenceTransformer

            _embedder = SentenceTransformer(current_app.config["EMBEDDING_MODEL"])
        except Exception:
            _embedder = False
    if _embedder:
        return _embedder.encode(texts, normalize_embeddings=True).tolist()
    return [_hash_embedding(text) for text in texts]


def cosine(left, right):
    if not left or not right or len(left) != len(right):
        return 0.0
    return sum(a * b for a, b in zip(left, right)) / (
        (math.sqrt(sum(a * a for a in left)) or 1.0) *
        (math.sqrt(sum(b * b for b in right)) or 1.0)
    )


def _keyword_score(query, text):
    terms = re.findall(r"\w+", query.lower())
    words = Counter(re.findall(r"\w+", text.lower()))
    return sum(words[term] for term in terms) / max(1, len(terms))


def hybrid_search(user_id, query, collection_id=None, document_ids=None, limit=12):
    statement = Chunk.query.join(Document).filter(Chunk.owner_id == user_id)
    if collection_id:
        statement = statement.filter(Document.collection_id == collection_id)
    if document_ids:
        statement = statement.filter(Chunk.document_id.in_(document_ids))
    candidates = statement.limit(5000).all()
    query_vector = embed([query])[0]
    semantic = sorted(candidates, key=lambda chunk: cosine(query_vector, chunk.embedding), reverse=True)[: max(50, limit * 4)]
    keyword = sorted(candidates, key=lambda chunk: _keyword_score(query, chunk.text), reverse=True)[: max(50, limit * 4)]
    scores = {}
    for ranking in (semantic, keyword):
        for rank, chunk in enumerate(ranking, 1):
            scores[chunk.id] = scores.get(chunk.id, 0.0) + 1.0 / (60 + rank)
    by_id = {chunk.id: chunk for chunk in candidates}
    fused = sorted(scores, key=scores.get, reverse=True)
    results = []
    threshold = current_app.config["RETRIEVAL_THRESHOLD"]
    for chunk_id in fused:
        chunk = by_id[chunk_id]
        semantic_score = cosine(query_vector, chunk.embedding)
        if semantic_score < threshold and _keyword_score(query, chunk.text) <= 0:
            continue
        results.append((chunk, scores[chunk_id], semantic_score))
    model_name = current_app.config.get("RERANKER_MODEL")
    if model_name and results:
        global _reranker
        try:
            if _reranker is None:
                from sentence_transformers import CrossEncoder

                _reranker = CrossEncoder(model_name)
            rerank_scores = _reranker.predict([(query, item[0].text) for item in results[:50]])
            results[:50] = sorted(
                [(*item, float(score)) for item, score in zip(results[:50], rerank_scores)],
                key=lambda item: item[3],
                reverse=True,
            )
        except Exception:
            current_app.logger.warning("CrossEncoder reranking unavailable", exc_info=True)
    return results[:limit]


def serialize_citation(chunk, rank, score):
    from extensions import db

    document = db.session.get(Document, chunk.document_id)
    return {
        "chunk_id": chunk.id,
        "document_id": chunk.document_id,
        "document": document.filename if document else None,
        "rank": rank,
        "score": round(float(score), 6),
        "quote": chunk.text[:500],
        "location": chunk.metadata_json,
    }

