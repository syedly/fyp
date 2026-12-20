import threading

from fastembed import TextEmbedding
from mem0.embeddings.base import EmbeddingBase

from ..core.errors import AIError

MODEL_NAME = "BAAI/bge-small-en-v1.5"


def _get_dense_model():
    with CachedFastEmbedEmbedding._model_lock:
        if CachedFastEmbedEmbedding._dense_model is None:
            CachedFastEmbedEmbedding._dense_model = TextEmbedding(model_name=MODEL_NAME)
    return CachedFastEmbedEmbedding._dense_model


def embed_texts(texts):
    if not texts:
        return []
    normalized = [text.replace("\n", " ") for text in texts]
    return [vector.tolist() for vector in _get_dense_model().embed(normalized)]


class CachedFastEmbedEmbedding(EmbeddingBase):
    _dense_model = None
    _model_lock = threading.Lock()

    def __init__(self, config=None):
        super().__init__(config)
        model_name = self.config.model or MODEL_NAME
        if model_name != MODEL_NAME:
            raise AIError(500, "MEMORY_EMBEDDER_CONFIG", "The configured local memory embedder is not supported.")
        self.dense_model = _get_dense_model()
        self.config.embedding_dims = self.config.embedding_dims or self.dense_model.embedding_size

    def embed(self, text, memory_action=None):
        return embed_texts([text])[0]

    def embed_batch(self, texts, memory_action="add"):
        return embed_texts(texts)
