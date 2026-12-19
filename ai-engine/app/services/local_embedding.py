import threading

from fastembed import TextEmbedding
from mem0.embeddings.base import EmbeddingBase

from ..core.errors import AIError

MODEL_NAME = "BAAI/bge-small-en-v1.5"


class CachedFastEmbedEmbedding(EmbeddingBase):
    _dense_model = None
    _model_lock = threading.Lock()

    def __init__(self, config=None):
        super().__init__(config)
        model_name = self.config.model or MODEL_NAME
        if model_name != MODEL_NAME:
            raise AIError(500, "MEMORY_EMBEDDER_CONFIG", "The configured local memory embedder is not supported.")
        with self._model_lock:
            if self._dense_model is None:
                self.__class__._dense_model = TextEmbedding(model_name=model_name)
        self.dense_model = self._dense_model
        self.config.embedding_dims = self.config.embedding_dims or self.dense_model.embedding_size

    def embed(self, text, memory_action=None):
        vectors = self.dense_model.embed((text.replace("\n", " "),))
        return next(vectors).tolist()

    def embed_batch(self, texts, memory_action="add"):
        normalized = [text.replace("\n", " ") for text in texts]
        return [vector.tolist() for vector in self.dense_model.embed(normalized)]
