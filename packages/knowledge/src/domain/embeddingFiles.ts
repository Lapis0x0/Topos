/**
 * The files a Transformers.js text-embedding export carries, by the names the
 * catalog publishes and the engine asks for.
 */
export const REQUIRED_MODEL_FILES: readonly string[] = ['config.json', 'tokenizer.json']

export const OPTIONAL_MODEL_FILES: readonly string[] = [
  'tokenizer_config.json',
  'special_tokens_map.json',
  'onnx/model_quantized.onnx',
  'onnx/model_fp16.onnx',
  'onnx/model_fp16.onnx_data',
]

export type EmbeddingDtype = 'q8' | 'fp16'

export const DTYPE_WEIGHT_FILES: Readonly<Record<EmbeddingDtype, readonly string[]>> = {
  q8: ['onnx/model_quantized.onnx'],
  fp16: ['onnx/model_fp16.onnx'],
}
