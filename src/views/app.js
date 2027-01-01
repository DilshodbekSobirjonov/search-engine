const byId = id => document.getElementById(id);
const selected = new Set();
const fileInput = byId('file');
const questionInput = byId('question');
const maxUploadBytes = Number(fileInput.dataset.maxBytes);
const maxTextUploadBytes = Number(fileInput.dataset.maxTextBytes);
let documents = [];
let uploading = false;
let asking = false;

function cloneTemplate(id) {
  return byId(id).content.firstElementChild.cloneNode(true);
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function status(id, message, error = false) {
  const element = byId(id);
  element.textContent = message;
  element.classList.toggle('error', error);
}

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
  return data;
}

function updateControls() {
  const hasDocuments = documents.length > 0;
  const canAsk = selected.size > 0 && !uploading;
  byId('source-bar').hidden = !hasDocuments;
  byId('add-document').hidden = hasDocuments;
  byId('model-select').hidden = !hasDocuments;
  byId('composer-note').hidden = hasDocuments;
  byId('add-document').disabled = uploading || asking;
  byId('add-document-top').disabled = uploading || asking;
  byId('quality').disabled = !canAsk || asking;
  questionInput.disabled = !canAsk;
  questionInput.placeholder = canAsk ? 'Ask anything about the document…' : hasDocuments ? 'Select at least one source…' : 'Add a document to search…';
  byId('ask-button').disabled = !canAsk || asking || !questionInput.value.trim();
  byId('welcome-text').textContent = canAsk ? 'Ask a question about the selected sources.' : hasDocuments ? 'Select a document to search.' : 'Add a document to start searching.';
  for (const control of byId('documents').querySelectorAll('input, button')) control.disabled = asking || uploading;

  // The same feedback moves to the header when the first index becomes available.
  const target = byId(hasDocuments ? 'source-feedback' : 'composer-feedback');
  if (byId('upload-feedback').parentElement !== target) target.append(byId('upload-feedback'));
  renderSourceTokens();
}

function renderSourceTokens() {
  const sources = documents.filter(source => selected.has(source.id));
  const known = sources.filter(source => Number.isFinite(source.tokenCount));
  const count = known.reduce((sum, source) => sum + source.tokenCount, 0);
  const unknown = known.length !== sources.length;
  const element = byId('source-tokens');
  element.hidden = !sources.length;
  element.textContent = !known.length ? 'Tokens: —' : `≈ ${formatTokens(count)}${unknown ? ' + ?' : ''} tokens`;
  element.title = 'Selected document size estimated by the local tokenizer, without duplicate chunk overlaps. Not an exact Gemini token count.';
}

function renderDocuments() {
  const container = byId('documents');
  container.replaceChildren();
  for (const source of documents) {
    const chip = cloneTemplate('document-template');
    const checkbox = chip.querySelector('input');
    checkbox.checked = selected.has(source.id);
    checkbox.setAttribute('aria-label', `Search in ${source.title}`);
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(source.id);
      else selected.delete(source.id);
      updateControls();
    });
    chip.querySelector('.document-format').textContent = source.format.toUpperCase();
    chip.querySelector('.document-title').textContent = source.title;
    const tokenLabel = chip.querySelector('.document-token-count');
    tokenLabel.hidden = !Number.isFinite(source.tokenCount);
    tokenLabel.textContent = `≈ ${formatTokens(source.tokenCount)}`;
    chip.title = `${source.title} · ${source.chunkCount} chunks${tokenLabel.hidden ? '' : ` · ${formatTokens(source.tokenCount)} tokens (${source.tokenCountModel}, local)`}`;
    chip.querySelector('.delete-document').addEventListener('click', () => removeDocument(source));
    container.append(chip);
  }
  updateControls();
}

async function refreshDocuments({ selectFirst = false } = {}) {
  documents = await readJson(await fetch('/api/documents'));
  const availableIds = new Set(documents.map(source => source.id));
  for (const id of selected) if (!availableIds.has(id)) selected.delete(id);
  if (selectFirst && !selected.size && documents.length) selected.add(documents[0].id);
  renderDocuments();
}

async function removeDocument(source) {
  if (asking || uploading || !confirm(`Delete the index for "${source.title}"?`)) return;
  try {
    const response = await fetch(`/api/documents/${encodeURIComponent(source.id)}`, { method: 'DELETE' });
    if (!response.ok) await readJson(response);
    selected.delete(source.id);
    await refreshDocuments({ selectFirst: true });
  } catch (error) {
    showUploadFeedback('', error.message, true);
  }
}

function showUploadFeedback(name, message, error = false) {
  byId('upload-feedback').hidden = false;
  byId('upload-name').textContent = name;
  status('upload-status', message, error);
}

function checkFile(file) {
  if (!file) return false;
  const limit = file.name.toLowerCase().endsWith('.pdf') ? maxUploadBytes : maxTextUploadBytes;
  if (file.size > limit) {
    showUploadFeedback(file.name, `File too large: ${(file.size / 1024 / 1024).toFixed(1)} MiB. Limit: ${limit / 1024 / 1024} MiB.`, true);
    return false;
  }
  if (!file.size) {
    showUploadFeedback(file.name, 'The file is empty.', true);
    return false;
  }
  return true;
}

function uploadFile(file) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const progress = byId('upload-progress');
    request.open('POST', '/api/documents');
    request.setRequestHeader('Content-Type', 'application/octet-stream');
    request.setRequestHeader('X-Document-Name', encodeURIComponent(file.name));
    request.upload.onprogress = event => {
      if (!event.lengthComputable) return;
      const percent = Math.round(event.loaded / event.total * 100);
      progress.value = percent;
      status('upload-status', `Uploading: ${percent}%`);
    };
    request.upload.onload = () => {
      progress.removeAttribute('value');
      status('upload-status', 'File uploaded. Building the local index…');
    };
    request.onload = () => {
      let data;
      try { data = JSON.parse(request.responseText); } catch { data = {}; }
      if (request.status >= 200 && request.status < 300 && data.id) resolve(data);
      else reject(new Error(data.error || `HTTP ${request.status}`));
    };
    request.onerror = () => reject(new Error('Server connection lost. Check npm start and the latest terminal logs.'));
    request.onabort = () => reject(new Error('Upload canceled.'));
    request.send(file);
  });
}

async function addDocument(file) {
  if (uploading || asking || !checkFile(file)) return;
  uploading = true;
  updateControls();
  showUploadFeedback(file.name, 'Preparing upload…');
  const progress = byId('upload-progress');
  progress.value = 0;
  progress.hidden = false;
  try {
    const source = await uploadFile(file);
    selected.clear();
    selected.add(source.id);
    await refreshDocuments();
    byId('upload-feedback').hidden = true;
    status('ask-status', '');
  } catch (error) {
    showUploadFeedback(file.name, error.message, true);
  } finally {
    progress.hidden = true;
    fileInput.value = '';
    uploading = false;
    updateControls();
  }
}

function formatTokens(count) {
  return Number(count || 0).toLocaleString('en-US');
}

function formatCost(amount) {
  if (amount > 0 && amount < 0.000001) return '< $0.000001';
  return `$${Number(amount || 0).toFixed(6)}`;
}

function nearBottom() {
  return document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 180;
}

function scrollToBottom() {
  window.scrollTo({ top: document.documentElement.scrollHeight });
}

function createRequest(question) {
  const article = cloneTemplate('request-template');
  article.querySelector('.question-bubble').textContent = question;
  byId('thread').append(article);
  byId('thread').hidden = false;
  byId('welcome').hidden = true;
  byId('workspace').classList.replace('welcome-mode', 'chat-mode');
  const run = {
    article,
    stageRows: new Map(),
    totals: { inputTokens: 0, outputTokens: 0, thoughtTokens: 0, totalTokens: 0 },
    missingUsage: false,
    estimatedCostUsd: 0,
    missingCost: false,
    startedAt: performance.now(),
  };
  run.timer = setInterval(() => renderWaiting(run), 1000);
  renderTotals(run);
  scrollToBottom();
  return run;
}

function renderWaiting(run) {
  let running = false;
  for (const item of run.stageRows.values()) {
    if (item.row.dataset.state !== 'running') continue;
    running = true;
    const seconds = Math.floor((performance.now() - item.startedAt) / 1000);
    const limit = item.timeoutMs ? ` / ${item.timeoutMs / 1000}` : '';
    item.row.querySelector('.stage-usage').textContent = `Running · ${seconds}${limit} s`;
  }
  if (!running && !run.stageRows.size) {
    const seconds = Math.floor((performance.now() - run.startedAt) / 1000);
    run.article.querySelector('.process-state').textContent = `Preparing · ${seconds} s`;
  }
}

function renderTotals(run) {
  const { totals, article } = run;
  article.querySelector('.process-total').textContent = `${run.missingUsage ? 'Counted: ' : ''}${formatTokens(totals.totalTokens)} tokens`;
  article.querySelector('.process-cost').textContent = `≈ ${formatCost(run.estimatedCostUsd)}${run.missingCost ? ' + ?' : ''}`;
  article.querySelector('.process-breakdown').textContent = `Input ${formatTokens(totals.inputTokens)} · Output ${formatTokens(totals.outputTokens)}${totals.thoughtTokens ? ` · Thinking ${formatTokens(totals.thoughtTokens)}` : ''}`;
  const dots = [...run.stageRows.values()].map(({ row }) => {
    const dot = node('span', 'process-dot');
    dot.dataset.state = row.dataset.state;
    dot.title = row.querySelector('.stage-title').textContent;
    return dot;
  });
  article.querySelector('.process-dots').replaceChildren(...dots);
}

function formatScore(value, digits = 2) {
  return typeof value === 'number' ? value.toFixed(digits) : '—';
}

function candidateDetails(candidate) {
  const details = node('details', 'candidate-details');
  const summary = node('summary', 'candidate-summary');
  summary.append(node('strong', '', `#${candidate.rank} · ${candidate.locator}`), node('span', 'candidate-title', candidate.title),
    node('span', 'candidate-score', `Cosine ${formatScore(candidate.semanticScore, 3)} · Lexical ${formatScore(candidate.lexicalScore, 3)}${typeof candidate.phraseWords === 'number' ? ` · Phrase ${candidate.phraseWords} words` : ''} · RRF ${formatScore(candidate.rankScore, 4)}`));
  details.append(summary, node('div', 'trace-meta', `Offsets ${candidate.start}-${candidate.end}`));
  if (candidate.matchedQuery) details.append(node('div', 'trace-meta', `Matched query: ${candidate.matchedQuery}`));
  details.append(node('pre', 'trace-text', candidate.text));
  return details;
}

function showTrace(row, label, content) {
  const details = row.querySelector('.stage-extras');
  details.hidden = false;
  details.querySelector('.trace-summary').textContent = label;
  details.querySelector('.trace-content').replaceChildren(...content);
}

function renderStageTrace(row, trace) {
  if (!trace) return;
  if (trace.query) {
    const query = row.querySelector('.stage-query');
    query.hidden = false;
    query.replaceChildren();
    if (trace.query.correctedQuestion) query.append(node('div', 'trace-meta', trace.query.fallback ? 'Question for evaluation' : 'Corrected question'),
      node('div', 'normalized-query', trace.query.correctedQuestion));
    if (!trace.query.correctedQuestion || trace.query.semanticQuery !== trace.query.correctedQuestion) query.append(
      node('div', 'trace-meta', 'Search query'), node('div', 'normalized-query', trace.query.semanticQuery));
    if (trace.query.subQueries?.length) {
      query.append(node('div', 'trace-meta', 'Independent local search queries'));
      for (const subQuery of trace.query.subQueries) query.append(node('div', 'normalized-query', subQuery));
    }
    if (trace.query.keywords.length) query.append(node('div', 'trace-meta', `Keywords: ${trace.query.keywords.join(' · ')}`));
    if (trace.query.answerLanguage) query.append(node('div', 'trace-meta', `Answer language: ${trace.query.answerLanguage === 'und' ? 'from original question' : trace.query.answerLanguage}`));
  }
  if (trace.retrieval && trace.retrieval.candidates.length) {
    showTrace(row, `Candidates (${trace.retrieval.candidates.length}) · ranking scores and text`, trace.retrieval.candidates.map(candidateDetails));
    row.querySelector('.stage-extras').open = true;
  }
  if (trace.context) {
    const { candidate, radius, words, chars, slices } = trace.context;
    const parts = [node('div', 'trace-meta', `Candidate #${candidate.rank} · ${candidate.title} · ${candidate.locator} · requested ±${radius} words · actual ${words} words / ${formatTokens(chars)} chars`)];
    for (const [index, slice] of slices.entries()) {
      const part = node('div', 'context-slice');
      part.append(node('strong', '', `c${index + 1} · ${slice.title} · ${slice.locator}`),
        node('div', 'trace-meta', `Offsets ${slice.start}–${slice.end}`), node('pre', 'trace-text', slice.text));
      parts.push(part);
    }
    showTrace(row, `Context sent to Decision (${slices.length} fragments, ${words} words)`, parts);
  }
  if (trace.decision && trace.thresholds) {
    const probabilities = row.querySelector('.stage-probabilities');
    probabilities.hidden = false;
    probabilities.replaceChildren();
    for (const [key, label, strict] of [['relevant', 'Relevance', false], ['sufficient', 'Complete answer', false], ['partial', 'At least partial', true]]) {
      const answer = trace.decision[key];
      if (!answer) continue;
      const threshold = trace.thresholds[key];
      const passes = strict ? answer.noul > threshold : answer.noul >= threshold;
      const metric = node('div', 'probability');
      metric.dataset.passes = String(passes);
      metric.title = `${key === 'partial' ? 'Evidence supports at least part of the answer, including a complete answer. ' : ''}P(yes): ${answer.noul}. Confidence: ${answer.confidence}. The threshold uses P(yes).`;
      metric.append(node('span', 'probability-label', label), node('strong', 'probability-value', formatScore(answer.noul)),
        node('small', '', `threshold ${strict ? '>' : '≥'} ${formatScore(threshold)}`));
      probabilities.append(metric);
    }
  }
  if (trace.action) {
    const action = row.querySelector('.stage-action');
    action.hidden = false;
    action.dataset.action = trace.action.type;
    action.textContent = trace.action.message;
  }
}

function updateStage(run, event) {
  const follow = nearBottom();
  const key = `${event.stage}:${event.round || 0}`;
  let item = run.stageRows.get(key);
  if (!item) {
    const row = cloneTemplate('stage-template');
    row.querySelector('.stage-title').textContent = event.label;
    row.querySelector('.stage-model').textContent = event.model || 'local';
    run.article.querySelector('.stages').append(row);
    item = { row, startedAt: performance.now(), counted: false, timeoutMs: event.timeoutMs };
    run.stageRows.set(key, item);
  }
  item.row.dataset.state = event.state;
  if (event.detail || event.state === 'running') item.row.querySelector('.stage-detail').textContent = event.detail || 'Running…';
  if (event.requestId) run.article.querySelector('.request-id').textContent = `· ${event.requestId}`;
  renderStageTrace(item.row, event.trace);
  const usage = item.row.querySelector('.stage-usage');
  if (event.state === 'running') renderWaiting(run);
  if (event.state !== 'running' && !item.costCounted) {
    item.costCounted = true;
    if (Number.isFinite(event.estimatedCostUsd)) run.estimatedCostUsd += event.estimatedCostUsd;
    else run.missingCost = true;
  }
  if (event.usage && !item.counted) {
    item.counted = true;
    for (const name of Object.keys(run.totals)) run.totals[name] += event.usage[name] || 0;
    const elapsed = ((event.durationMs ?? (performance.now() - item.startedAt)) / 1000).toFixed(1);
    usage.replaceChildren(
      node('strong', '', `${formatTokens(event.usage.totalTokens)} tokens · ${Number.isFinite(event.estimatedCostUsd) ? `≈ ${formatCost(event.estimatedCostUsd)}` : 'cost —'}`),
      node('small', '', `in ${formatTokens(event.usage.inputTokens)} · out ${formatTokens(event.usage.outputTokens)}${event.usage.thoughtTokens ? ` · thinking ${formatTokens(event.usage.thoughtTokens)}` : ''} · ${elapsed} s`),
    );
  } else if (event.state !== 'running' && !item.counted) {
    const elapsed = ((event.durationMs ?? (performance.now() - item.startedAt)) / 1000).toFixed(1);
    usage.replaceChildren(node('strong', '', event.state === 'failed' ? 'Error' : 'Token usage unknown'), node('small', '', `${elapsed} s · token usage unknown`));
    run.missingUsage = true;
  }
  run.article.querySelector('.process-state').textContent = event.state === 'running' ? event.label : 'Processing…';
  renderTotals(run);
  if (follow) scrollToBottom();
}

function renderResult(run, result) {
  const { article } = run;
  article.querySelector('.result').hidden = false;
  article.querySelector('.answer').textContent = result.answer;
  article.querySelector('.result-state').textContent = ({ partial: 'Partial answer', insufficient: 'Insufficient evidence' })[result.status] || '';
  const citations = article.querySelector('.citations');
  for (const citation of result.citations || []) {
    const card = node('div', 'citation');
    card.append(node('strong', '', `${citation.title} · ${citation.locator}`), node('p', '', citation.text));
    citations.append(card);
  }
  if (citations.children.length) {
    article.querySelector('.sources-details').hidden = false;
    article.querySelector('.sources-summary').textContent = `Sources (${citations.children.length})`;
  }
  article.querySelector('.process-state').textContent = `Done · ${(result.durationMs / 1000).toFixed(1)} s`;
  if (result.cost) {
    run.estimatedCostUsd = result.cost.estimatedUsd;
    run.missingCost = !result.cost.complete;
  }
  renderTotals(run);
  const duration = article.querySelector('.process-duration');
  duration.hidden = false;
  duration.textContent = `${(result.durationMs / 1000).toFixed(1)} s`;
  article.querySelector('.request-process').open = false;
}

function renderRequestError(run, error) {
  run.article.querySelector('.process-state').textContent = 'Error';
  run.article.querySelector('.process-state').classList.add('error');
  for (const item of run.stageRows.values()) if (item.row.dataset.state === 'running') {
    item.row.dataset.state = 'failed';
    item.row.querySelector('.stage-usage').textContent = 'No data';
    run.missingUsage = true;
    run.missingCost = true;
  }
  run.article.querySelector('.request-process').open = true;
  renderTotals(run);
  run.article.querySelector('.result').hidden = false;
  run.article.querySelector('.answer-label').textContent = 'Request failed';
  run.article.querySelector('.answer').textContent = error.message;
}

async function consumeStream(response, run) {
  if (!response.ok) return readJson(response);
  if (!response.body) throw new Error('The server did not return a data stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let receivedResult = false;
  function processLine(line) {
    if (!line.trim()) return;
    const event = JSON.parse(line);
    if (event.type === 'stage') updateStage(run, event);
    if (event.type === 'error') throw new Error(event.message);
    if (event.type === 'result') {
      const follow = nearBottom();
      renderResult(run, event.result);
      receivedResult = true;
      if (follow) scrollToBottom();
    }
  }
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
    }
    processLine(buffer + decoder.decode());
    if (!receivedResult) throw new Error('The server ended the stream without a result.');
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function resizeQuestion() {
  questionInput.style.height = 'auto';
  questionInput.style.height = `${Math.min(questionInput.scrollHeight, 208)}px`;
}

byId('add-document').addEventListener('click', () => fileInput.click());
byId('add-document-top').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (file) void addDocument(file);
  if (!uploading) fileInput.value = '';
});
questionInput.addEventListener('input', () => { resizeQuestion(); updateControls(); });
questionInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!byId('ask-button').disabled) byId('ask-form').requestSubmit();
  }
});

byId('ask-form').addEventListener('submit', async event => {
  event.preventDefault();
  const question = questionInput.value.trim();
  if (!question || asking || uploading || !selected.size) return;
  const options = { question, sourceIds: [...selected], quality: byId('quality').value };
  asking = true;
  const run = createRequest(question);
  questionInput.value = '';
  resizeQuestion();
  updateControls();
  status('ask-status', '');
  try {
    const response = await fetch('/api/ask/stream', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(options),
    });
    await consumeStream(response, run);
  } catch (error) {
    renderRequestError(run, error);
    scrollToBottom();
  } finally {
    clearInterval(run.timer);
    asking = false;
    updateControls();
  }
});

refreshDocuments({ selectFirst: true }).catch(error => {
  showUploadFeedback('', `Could not load documents: ${error.message}`, true);
});
updateControls();
