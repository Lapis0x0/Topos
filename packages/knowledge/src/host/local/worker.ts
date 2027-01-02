/**
 * The worker's code, as text: the host is bundled into one file, which a worker
 * cannot be started from, and the engine is only there once downloaded.
 */
export const WORKER_SOURCE = `
const { parentPort, workerData } = require('node:worker_threads')
const { engine, modelDir, dtype, device, pooling, normalize, maxTokens } = workerData

let loading
async function load() {
  const { AutoModel, AutoTokenizer, env, mean_pooling } = await import(engine)
  env.allowRemoteModels = false
  env.useFSCache = false
  const tokenizer = await AutoTokenizer.from_pretrained(modelDir, { local_files_only: true })
  const model = await AutoModel.from_pretrained(modelDir, { local_files_only: true, device, dtype })
  return { tokenizer, model, mean_pooling }
}

async function embed(texts) {
  const { tokenizer, model, mean_pooling } = await (loading ??= load())
  const inputs = tokenizer(texts, { padding: true, truncation: true, max_length: maxTokens })
  const outputs = await model(inputs)
  let result = outputs.last_hidden_state ?? outputs.logits ?? outputs.token_embeddings
  if (!result) throw new Error('the model produced no output')
  if (pooling === 'mean') result = mean_pooling(result, inputs.attention_mask)
  // the last token's state: right only because such a model's tokenizer pads on the left
  else if (pooling === 'last-token') result = result.slice(null, -1)
  else result = result.slice(null, 0)
  if (normalize) result = result.normalize(2, -1)
  return result.tolist().map((row) => Float32Array.from(row))
}

parentPort.on('message', (texts) => {
  embed(texts).then(
    (vectors) => parentPort.postMessage({ vectors }, vectors.map((vector) => vector.buffer)),
    (error) => parentPort.postMessage({ error: String(error && error.message || error) }),
  )
})
`
