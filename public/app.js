const CLIENT_STATUS = [
  ["anfrage", "Anfrage"],
  ["angebot", "Angebot"],
  ["aktiv", "Aktiv"],
  ["pause", "Pause"],
  ["beendet", "Beendet"],
];

const CONTRACT_STATUS = [
  ["entwurf", "Entwurf"],
  ["aktiv", "Aktiv"],
  ["beendet", "Beendet"],
];

const PROJECT_STATUS = [
  ["geplant", "Geplant"],
  ["laufend", "Laufend"],
  ["abgeschlossen", "Abgeschlossen"],
];

const app = document.querySelector("#app");
let workspace = null;
let clients = [];
let selectedId = null;
let draft = null;
let filter = "alle";
let query = "";
let error = "";

const label = (list, value) => list.find(([id]) => id === value)?.[1] ?? value;

function blankClient() {
  return {
    id: crypto.randomUUID(),
    status: "anfrage",
    company: "",
    street: "",
    zip: "",
    city: "",
    website: "",
    email: "",
    phone: "",
    notes: "",
    contacts: [],
    contracts: [],
    projects: [],
    isNew: true,
  };
}

function blankContact() {
  return { id: crypto.randomUUID(), name: "", role: "", email: "", phone: "" };
}

function blankContract() {
  return { id: crypto.randomUUID(), title: "", started: "", status: "entwurf" };
}

function blankProject() {
  return { id: crypto.randomUUID(), name: "", status: "geplant", note: "" };
}

function stored() {
  return clients.find((client) => client.id === selectedId) ?? null;
}

function snapshot(client) {
  if (!client) return "";
  const { isNew, ...rest } = client;
  return JSON.stringify(rest);
}

function dirty() {
  if (!draft) return false;
  if (draft.isNew) {
    return Boolean(
      draft.company.trim()
      || draft.street || draft.zip || draft.city || draft.email || draft.phone || draft.website || draft.notes
      || draft.contacts.length || draft.contracts.length || draft.projects.length
      || draft.status !== "anfrage",
    );
  }
  return snapshot(draft) !== snapshot(stored());
}

function listSource() {
  const rows = clients.map((client) => {
    if (!draft || draft.isNew || client.id !== draft.id) return client;
    return {
      ...client,
      company: draft.company.trim() || client.company,
      status: draft.status,
      city: draft.city,
      zip: draft.zip,
      email: draft.email,
      contacts: draft.contacts,
      projects: draft.projects,
    };
  });
  if (draft?.isNew) {
    rows.unshift({
      ...draft,
      company: draft.company.trim() || "Neuer Kunde",
    });
  }
  return rows;
}

function visibleClients() {
  const q = query.trim().toLowerCase();
  return listSource().filter((client) => {
    const statusOk = filter === "alle" || client.status === filter;
    if (!statusOk) return false;
    if (!q) return true;
    const hay = [
      client.company,
      client.city,
      client.email,
      ...client.contacts.map((item) => `${item.name} ${item.email}`),
      ...client.projects.map((item) => item.name),
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function field(title, name, value, type = "text") {
  const wrap = el("label");
  wrap.append(el("span", null, title));
  const input = document.createElement(type === "textarea" ? "textarea" : "input");
  if (type !== "textarea") input.type = type;
  input.name = name;
  input.value = value ?? "";
  wrap.append(input);
  return wrap;
}

function selectField(title, name, value, options) {
  const wrap = el("label");
  wrap.append(el("span", null, title));
  const select = document.createElement("select");
  select.name = name;
  options.forEach(([id, nameLabel]) => {
    const option = document.createElement("option");
    option.value = id;
    option.textContent = nameLabel;
    option.selected = id === value;
    select.append(option);
  });
  wrap.append(select);
  return wrap;
}

function render() {
  app.replaceChildren();
  if (!workspace) {
    app.append(el("p", "banner", "CRM wird geladen."));
    return;
  }

  const shell = el("div", "shell");
  const top = el("header", "top");
  const brand = el("div", "brand");
  brand.append(el("div", "word", "CRM"));
  brand.append(el("div", "by", "von IVEM"));
  const space = el("div", "workspace");
  space.append(el("strong", null, workspace.name));
  const count = clients.length === 1 ? "1 Kunde" : `${clients.length} Kunden`;
  space.append(el("span", null, `${workspace.city} · ${count}`));
  const side = el("div", "top-side");
  const out = el("button", "logout", "Abmelden");
  out.type = "button";
  out.addEventListener("click", async () => {
    await fetch("/api/logout", { method: "POST" });
    location.assign("/");
  });
  side.append(space, out);
  top.append(brand, side);

  const layout = el("div", "layout");
  layout.append(renderList(), renderCard());
  shell.append(top, layout);
  app.append(shell);
  document.title = `${workspace.name} · CRM`;
}

function renderList() {
  const pane = el("aside", "list-pane");
  const tools = el("div", "list-tools");
  const search = document.createElement("input");
  search.className = "search";
  search.type = "search";
  search.placeholder = "Firma, Ort, Person";
  search.value = query;
  search.setAttribute("aria-label", "Kunden suchen");
  search.addEventListener("input", () => {
    query = search.value;
    paintList();
  });

  const filters = el("div", "filters");
  [["alle", "Alle"], ...CLIENT_STATUS].forEach(([id, name]) => {
    const button = el("button", `filter${filter === id ? " active" : ""}`, name);
    button.type = "button";
    const amount = id === "alle"
      ? clients.length
      : clients.filter((client) => client.status === id).length;
    button.append(document.createTextNode(` ${amount}`));
    button.addEventListener("click", () => {
      filter = id;
      render();
    });
    filters.append(button);
  });
  tools.append(search, filters);

  const list = el("div", "list");
  list.id = "client-list";
  pane.append(tools, list);
  const add = el("button", "add", "Neuer Kunde");
  add.type = "button";
  add.addEventListener("click", () => openNew());
  pane.append(add);
  fillList(list);
  return pane;
}

function fillList(list) {
  list.replaceChildren();
  const rows = visibleClients();
  if (!rows.length) {
    list.append(el("p", "empty", "Keine Kunden in dieser Ansicht."));
    return;
  }
  rows.forEach((client) => {
    const button = el("button", `client-btn${client.id === selectedId ? " selected" : ""}`);
    button.type = "button";
    button.append(el("strong", null, client.company));
    const meta = el("div", "row-meta");
    const place = [client.zip, client.city].filter(Boolean).join(" ");
    const projects = client.projects.length === 1 ? "1 Projekt" : `${client.projects.length} Projekte`;
    meta.append(el("small", null, place || "Ohne Ort"));
    meta.append(el("span", `pill ${client.status}`, label(CLIENT_STATUS, client.status)));
    button.append(meta);
    button.append(el("small", null, projects));
    button.addEventListener("click", () => selectClient(client.id));
    list.append(button);
  });
}

function paintList() {
  const list = document.querySelector("#client-list");
  if (list) fillList(list);
}

function renderCard() {
  const pane = el("main", "card-pane");
  if (!draft) {
    pane.append(el("p", "empty", "Wählen Sie einen Kunden oder legen Sie einen neuen an."));
    return pane;
  }

  const sheet = el("article", "sheet");
  const head = el("div", "sheet-head");
  head.append(el("h1", null, draft.company.trim() || "Neuer Kunde"));
  sheet.append(head);

  const choices = el("div", "choices");
  CLIENT_STATUS.forEach(([id, name]) => {
    const button = el("button", `status-choice${draft.status === id ? " selected" : ""}`, name);
    button.type = "button";
    button.addEventListener("click", () => {
      draft.status = id;
      render();
    });
    choices.append(button);
  });
  sheet.append(choices);

  const company = el("section", "section");
  company.append(el("h2", null, "Firma"));
  const grid = el("div", "grid");
  const companyField = field("Firmenname", "company", draft.company);
  companyField.classList.add("wide");
  const street = field("Straße", "street", draft.street);
  street.classList.add("wide");
  grid.append(
    companyField,
    street,
    field("PLZ", "zip", draft.zip),
    field("Ort", "city", draft.city),
    field("E-Mail", "email", draft.email, "email"),
    field("Telefon", "phone", draft.phone, "tel"),
    field("Website", "website", draft.website, "url"),
  );
  const notes = field("Notiz", "notes", draft.notes, "textarea");
  notes.classList.add("wide");
  grid.append(notes);
  grid.addEventListener("input", (event) => {
    const input = event.target;
    if (input.name && input.name in draft) draft[input.name] = input.value;
    const title = sheet.querySelector("h1");
    if (title && input.name === "company") title.textContent = draft.company.trim() || "Neuer Kunde";
    paintSaveState();
    paintList();
  });
  company.append(grid);
  sheet.append(company);

  sheet.append(renderCollection("Ansprechpartner", draft.contacts, blankContact, (item) => {
    const block = el("div", "block");
    block.dataset.kind = "contacts";
    block.dataset.id = item.id;
    const gridRow = el("div", "grid");
    gridRow.append(
      field("Name", "name", item.name),
      field("Rolle", "role", item.role),
      field("E-Mail", "email", item.email, "email"),
      field("Telefon", "phone", item.phone, "tel"),
    );
    block.append(gridRow, removeButton(() => removeItem(draft.contacts, item.id)));
    return block;
  }, () => draft.contacts.push(blankContact())));

  sheet.append(renderCollection("Verträge", draft.contracts, blankContract, (item) => {
    const block = el("div", "block");
    block.dataset.kind = "contracts";
    block.dataset.id = item.id;
    const gridRow = el("div", "grid");
    const title = field("Bezeichnung", "title", item.title);
    title.classList.add("wide");
    gridRow.append(
      title,
      field("Beginn", "started", item.started, "date"),
      selectField("Status", "status", item.status, CONTRACT_STATUS),
    );
    block.append(gridRow, removeButton(() => removeItem(draft.contracts, item.id)));
    return block;
  }, () => draft.contracts.push(blankContract())));

  sheet.append(renderCollection("Projekte", draft.projects, blankProject, (item) => {
    const block = el("div", "block");
    block.dataset.kind = "projects";
    block.dataset.id = item.id;
    const gridRow = el("div", "grid");
    const name = field("Name", "name", item.name);
    const note = field("Notiz", "note", item.note);
    gridRow.append(name, selectField("Status", "status", item.status, PROJECT_STATUS), note);
    note.classList.add("wide");
    block.append(gridRow, removeButton(() => removeItem(draft.projects, item.id)));
    return block;
  }, () => draft.projects.push(blankProject())));

  sheet.addEventListener("input", onNestedInput);
  sheet.addEventListener("change", onNestedInput);

  const actions = el("div", "actions");
  const save = el("button", "primary", "Speichern");
  save.type = "button";
  save.id = "save";
  save.addEventListener("click", saveDraft);
  const revert = el("button", "ghost", "Verwerfen");
  revert.type = "button";
  revert.addEventListener("click", () => {
    if (draft.isNew) {
      draft = null;
      selectedId = clients[0]?.id ?? null;
      if (selectedId) draft = structuredClone(stored());
    } else {
      draft = structuredClone(stored());
    }
    error = "";
    render();
  });
  const remove = el("button", "text-btn danger", "Kunde löschen");
  remove.type = "button";
  remove.addEventListener("click", removeClient);
  actions.append(save, revert, remove);
  const note = el("span", "dirty", "");
  note.id = "dirty";
  actions.append(note);
  sheet.append(actions);
  if (error) sheet.append(el("p", "error", error));
  pane.append(sheet);
  queueMicrotask(paintSaveState);
  return pane;
}

function renderCollection(title, items, create, draw, add) {
  const section = el("section", "section");
  const head = el("div", "block-head");
  head.append(el("h2", null, title));
  const button = el("button", "text-btn", "Hinzufügen");
  button.type = "button";
  button.addEventListener("click", () => {
    add();
    render();
  });
  head.append(button);
  section.append(head);
  if (!items.length) section.append(el("p", "muted", "Noch nichts eingetragen."));
  items.forEach((item) => section.append(draw(item)));
  return section;
}

function removeButton(onClick) {
  const row = el("div", "block-head");
  const button = el("button", "text-btn danger", "Entfernen");
  button.type = "button";
  button.addEventListener("click", () => {
    onClick();
    render();
  });
  row.append(button);
  return row;
}

function removeItem(list, id) {
  const index = list.findIndex((item) => item.id === id);
  if (index >= 0) list.splice(index, 1);
}

function onNestedInput(event) {
  const block = event.target.closest("[data-kind]");
  if (!block) return;
  const list = draft[block.dataset.kind];
  const item = list.find((entry) => entry.id === block.dataset.id);
  if (!item || !(event.target.name in item)) return;
  item[event.target.name] = event.target.value;
  paintSaveState();
  paintList();
}

function paintSaveState() {
  const note = document.querySelector("#dirty");
  const save = document.querySelector("#save");
  if (!note || !save) return;
  const changed = dirty();
  note.textContent = changed ? "Änderungen nicht gespeichert" : "";
  save.disabled = !changed;
}

function confirmLeave() {
  if (!dirty()) return true;
  return window.confirm("Änderungen an diesem Kunden sind nicht gespeichert. Trotzdem wechseln?");
}

function selectClient(id) {
  if (id === selectedId) return;
  if (!confirmLeave()) return;
  selectedId = id;
  draft = structuredClone(stored());
  error = "";
  render();
}

function openNew() {
  if (!confirmLeave()) return;
  draft = blankClient();
  selectedId = draft.id;
  error = "";
  filter = "alle";
  render();
}

async function saveDraft() {
  error = "";
  if (!draft.company.trim()) {
    error = "Firmenname fehlt.";
    render();
    return;
  }
  const { isNew, ...clean } = draft;
  clean.company = clean.company.trim();
  const next = isNew
    ? [...clients, clean]
    : clients.map((client) => (client.id === clean.id ? clean : client));
  const ok = await persist(next);
  if (!ok) return;
  selectedId = clean.id;
  draft = structuredClone(stored());
  render();
}

async function removeClient() {
  if (draft.isNew) {
    draft = null;
    selectedId = clients[0]?.id ?? null;
    if (selectedId) draft = structuredClone(stored());
    render();
    return;
  }
  const name = draft.company || "diesen Kunden";
  if (!window.confirm(`${name} aus diesem Arbeitsbereich löschen?`)) return;
  const next = clients.filter((client) => client.id !== draft.id);
  const ok = await persist(next);
  if (!ok) return;
  selectedId = clients[0]?.id ?? null;
  draft = selectedId ? structuredClone(stored()) : null;
  render();
}

async function persist(next) {
  const response = await fetch("/api/state", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ clients: next }),
  });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.assign("/");
    return false;
  }
  if (!response.ok) {
    error = body.error || "Speichern fehlgeschlagen.";
    render();
    return false;
  }
  workspace = body.workspace;
  clients = body.clients;
  return true;
}

async function load() {
  const response = await fetch("/api/state");
  if (response.status === 401) {
    location.assign("/");
    return;
  }
  if (!response.ok) {
    app.append(el("p", "banner", "Die Kundendaten konnten nicht geladen werden."));
    return;
  }
  const body = await response.json();
  workspace = body.workspace;
  clients = body.clients;
  selectedId = clients[0]?.id ?? null;
  draft = selectedId ? structuredClone(stored()) : null;
  render();
}

load();
