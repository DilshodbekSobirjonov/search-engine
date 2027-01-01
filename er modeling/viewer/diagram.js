const { entities, relationships } = window.semanticSearchModel;
const diagram = document.querySelector('#diagram');
const details = document.querySelector('#details');
const example = document.querySelector('#example');
const exampleLabel = document.querySelector('#example-label');
let mode = 'local';
let selected = 'entries';
let selectedField = null;

function el(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function select(entityName, fieldName = null) {
  selected = entityName;
  selectedField = fieldName;
  for (const card of diagram.querySelectorAll('.entity')) {
    card.dataset.active = String(card.dataset.entity === selected);
    for (const button of card.querySelectorAll('.field')) {
      button.setAttribute('aria-pressed', String(card.dataset.entity === selected && button.dataset.field === selectedField));
    }
  }
  renderDetails();
}

function renderEntity(entity) {
  const card = el('article', 'entity');
  card.dataset.color = entity.color;
  card.dataset.entity = entity.name;
  const title = el('button', 'entity-title');
  title.type = 'button';
  title.append(el('span', 'entity-name', entity.name), el('span', 'entity-label', entity.label));
  title.addEventListener('click', () => select(entity.name));
  card.append(title);
  const header = el('div', 'field-head');
  header.append(el('span'), el('span', null, 'Field'), el('span', null, 'Type'));
  card.append(header);
  for (const field of entity.fields) {
    const row = el('button', 'field');
    row.type = 'button';
    row.dataset.field = field.name;
    row.setAttribute('aria-label', `${entity.name}.${field.name}: ${field[mode]}`);
    const marker = field.key ? el('span', `key ${field.key.toLowerCase()}`, field.key) : el('span', field.required ? '' : 'optional-symbol', field.required ? '' : '?');
    row.append(marker, el('span', 'field-name', field.name), el('span', 'field-type', field[mode]));
    row.addEventListener('click', () => select(entity.name, field.name));
    card.append(row);
  }
  return card;
}

function renderRelation(relation) {
  const node = el('div', 'relation');
  node.title = `${relation.from} → ${relation.to}: ${relation.field}`;
  node.setAttribute('aria-label', `${relation.from} to ${relation.to}, one-to-many`);
  node.append(el('span', 'relation-label', relation.cardinality), el('span', 'relation-wire'));
  return node;
}

function renderDiagram() {
  diagram.replaceChildren();
  entities.forEach((entity, index) => {
    if (index > 0) diagram.append(renderRelation(relationships[index - 1]));
    diagram.append(renderEntity(entity));
  });
  select(selected, selectedField);
}

function renderDetails() {
  const entity = entities.find(item => item.name === selected);
  details.replaceChildren(el('h2', null, `${entity.name} — ${entity.label}`), el('p', 'summary', entity.description));
  const fields = el('dl');
  for (const field of entity.fields) {
    if (selectedField && field.name !== selectedField) continue;
    const label = `${field.name} · ${field[mode]}${field.required ? '' : ' · optional'}`;
    fields.append(el('dt', null, label), el('dd', null, field.description));
    if (field.references) fields.append(el('dd', null, `Reference: ${field.references}`));
  }
  details.append(fields);
  if (entity.constraints) {
    const constraint = el('ul', 'constraint');
    entity.constraints.forEach(text => constraint.append(el('li', null, text)));
    details.append(constraint);
  }
  exampleLabel.textContent = entity.name;
  example.textContent = JSON.stringify(entity.example, null, 2);
}

for (const button of document.querySelectorAll('[data-mode]')) {
  button.addEventListener('click', () => {
    mode = button.dataset.mode;
    for (const option of document.querySelectorAll('[data-mode]')) option.setAttribute('aria-pressed', String(option === button));
    renderDiagram();
  });
}

renderDiagram();
