const $ = (selector) => document.querySelector(selector);
const labels = {
  chat: "대화",
  discover: "둘러보기",
  archive: "보관함",
  settings: "내 비서",
};
const prompts = {
  booking: "저녁 6시 반에 한 명 예약해 줘.",
  remember: "기차는 창가 좌석을 좋아해. 기억해 줘",
  recall: "저장한 메모를 보여 줘",
};
let state = {
  mode: "demo",
  messages: [],
  approvals: [],
  notes: [],
  busy: false,
};
let tab = "chat",
  working = false,
  pending = "",
  delivery = "",
  partial = "",
  activity = "",
  decidingId = null,
  scrollToLatest = false;
const content = $("#content"),
  draft = $("#draft"),
  scroller = $("#scroll");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, className, action) {
  const node = element("button", text, className);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
function notice(text = "") {
  $("#notice").textContent = text;
  $("#notice").hidden = !text;
}
function settingsSignature(s) {
  return JSON.stringify([
    s.tools,
    s.activity,
    s.connections,
    s.contacts,
    s.guests,
    s.allowance,
    s.savedSites,
    s.organizer?.profile,
    s.organizer?.collection,
    s.organizer?.preset,
  ]);
}
function controls() {
  $("#profile span").textContent = state.organizer?.profile?.name || "쪽지";
  $("#profile img").className =
    "tone-" + (state.organizer?.profile?.color || "leaf");
  $("#send").disabled =
    !draft.value.trim() || working || state.busy || state.approvals.length > 0;
  $("#refresh").disabled = working;
  document
    .querySelectorAll(".approval button, #connect-form button, #disconnect")
    .forEach((el) => {
      el.disabled = working;
    });
}
function fill(which) {
  navigate("chat");
  if (!state.approvals.length) {
    draft.value = prompts[which];
    draft.focus();
  } else $(".approval button")?.focus();
  controls();
}
function turn(message) {
  const node = element("div", "", "turn " + message.role);
  node.append(document.createTextNode(message.text));
  return node;
}
function approval(item) {
  const card = element("article", "", "panel approval");
  let detail = item.arguments;
  try {
    const args = JSON.parse(detail);
    detail =
      item.tool === "list_notes"
        ? args.query || "최근 기억 최대 20개"
        : ["save_note", "analyze_text"].includes(item.tool)
          ? (args.text ?? detail)
          : detail;
  } catch {
    /* Preserve the original tool arguments. */
  }
  const titles = {
    browser_handoff: "맥에서 직접 조작할 차례예요",
    browser_act: "작업 브라우저에서 이 동작을 실행할까요?",
    browser_open: "작업 사이트를 열까요?",
    browser_read: "작업 화면을 확인할까요?",
    browser_receipt: "사이트의 예약 확인 문구를 남길까요?",
    save_note: "이 내용을 보관함에 저장할까요?",
    list_notes: "보관함에서 기억을 검색할까요?",
    analyze_text: "이 글을 격리 환경에서 분석할까요?",
  };
  const display = item.display || detail;
  const siteAction = item.tool === "browser_act" && item.display;
  const lines = siteAction ? display.split("\n") : [];
  card.append(
    element(
      "h3",
      siteAction
        ? lines.shift()
        : item.title ||
            titles[item.tool] ||
            state.tools?.find((t) => t.id === item.tool)?.title ||
            item.tool,
    ),
  );
  const context = siteAction ? lines.join("\n") : display;
  if (context) card.append(element("p", context));
  if (siteAction && state.browser?.image) {
    const preview = element("button", "", "approval-preview");
    preview.type = "button";
    preview.setAttribute("aria-expanded", "false");
    const caption = element("span", "크게 보기");
    preview.append(browserImage(state.browser), caption);
    preview.onclick = () => {
      const expand = preview.getAttribute("aria-expanded") === "false";
      preview.setAttribute("aria-expanded", String(expand));
      caption.textContent = expand ? "접기" : "크게 보기";
    };
    card.append(preview);
  }
  const actions = element("div", "", "actions");
  actions.append(
    button(
      item.tool === "browser_handoff" ? "입력 완료 · 계속" : "승인하기",
      "primary",
      () => perform("decide", item.id, "approve"),
    ),
    button("거절", "secondary", () => perform("decide", item.id, "reject")),
  );
  card.append(actions);
  return card;
}
function typingIndicator() {
  const hint = element("div", "", "typing-indicator");
  hint.setAttribute("role", "status");
  hint.setAttribute("aria-label", "답장 작성 중");
  for (let i = 0; i < 3; i++) {
    const dot = element("span", "", "typing-dot");
    dot.setAttribute("aria-hidden", "true");
    hint.append(dot);
  }
  return hint;
}
function showChat() {
  if (!state.messages.length && !state.approvals.length && !pending) {
    if (!content.querySelector(".welcome"))
      content.replaceChildren($("#welcome").content.cloneNode(true));
    const live = state.mode === "live";
    const suggestion = content.querySelector(".suggestions button");
    suggestion.dataset.prompt = live ? "booking" : "remember";
    suggestion.textContent = live ? "예약 맡기기" : "내 취향 기억하기";
    content.querySelector(".welcome h2").textContent = live
      ? "무엇을 맡길까요?"
      : "무엇을 기억해 둘까요?";
    return;
  }
  let feed = content.querySelector(".feed");
  if (!feed) {
    feed = element("div", "", "feed");
    content.replaceChildren(feed);
  }
  const nodes = new Map(
    Array.from(feed.children, (node) => [node.dataset.key, node]),
  );
  const rows = [];
  const lastUser = state.messages.findLast((message) => message.role === "user");
  let receiptLabel = "";
  function addReceipt(key, label) {
    receiptLabel = label;
    rows.push([key, () => {
      const node = element("span", label, "delivery");
      node.setAttribute("role", "status");
      return node;
    }]);
  }
  for (const message of state.messages) {
    rows.push([message.id, () => turn(message)]);
    if (!pending && message === lastUser && message.readAt)
      addReceipt("receipt-" + message.id, "읽음");
  }
  if (pending) {
    rows.push(["pending", () => turn({ role: "user", text: pending })]);
    addReceipt("receipt-pending", delivery || "전송 중");
  }
  for (const item of state.approvals.filter((item) => item.id !== decidingId))
    rows.push([item.id, () => approval(item)]);
  if (partial)
    rows.push(["partial", () => turn({ role: "assistant", text: partial })]);
  if (activity) rows.push(["activity", () => element("span", activity, "waiting")]);
  else if (!partial && (delivery === "읽음" || decidingId || state.replying))
    rows.push(["typing", typingIndicator]);
  const wanted = new Set(rows.map(([key]) => key));
  for (const [key, node] of nodes) if (!wanted.has(key)) node.remove();
  rows.forEach(([key, make], index) => {
    const existing = nodes.get(key);
    if (existing) {
      if (existing.classList.contains("delivery") && existing.textContent !== receiptLabel) {
        existing.textContent = receiptLabel;
        if (!reduced.matches) existing.animate([{opacity: 0.45}, {opacity: 1}], {duration: 140});
      }
      if (existing.classList.contains("waiting") && existing.textContent !== activity)
        existing.textContent = activity;
      return;
    }
    const node = make();
    node.dataset.key = key;
    node.classList.add("fresh");
    feed.insertBefore(node, feed.children[index] ?? null);
  });
  if (scrollToLatest) {
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: reduced.matches || pending || decidingId ? "instant" : "smooth",
    });
    scrollToLatest = false;
  }
}
// Keep the bubbles already on screen when the host supplies their durable IDs.
function settleChatRows(previous, next) {
  if (!pending && !partial) return;
  const seen = new Set(previous.messages.map((message) => message.id));
  const added = next.messages.filter((message) => !seen.has(message.id));
  const sent = added.find((message) => message.role === "user");
  const reply = added.findLast((message) => message.role === "assistant");
  for (const [key, text, message] of [
    ["pending", pending, sent],
    ["partial", partial, reply],
  ]) {
    const node = content.querySelector(`[data-key="${key}"]`);
    if (node && message && text === message.text) {
      node.dataset.key = message.id;
      if (key === "pending") {
        const receipt = content.querySelector('[data-key="receipt-pending"]');
        if (receipt) receipt.dataset.key = "receipt-" + message.id;
      }
    }
  }
}
const nearEnd = () =>
  scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 65;
window.notebook.onProgress((event) => {
  if (!working) return;
  if (event.type === "receipt" || event.type === "activity") {
    if (event.type === "activity") activity = event.label;
    else if (pending) delivery = event.status === "read" ? "읽음" : "전송됨";
    const follow = nearEnd();
    if (tab === "chat") {
      showChat();
      if (follow) scroller.scrollTop = scroller.scrollHeight;
    }
    return;
  }
  const follow = nearEnd();
  activity = "";
  partial = event.type === "reset" ? "" : partial + event.delta;
  if (tab !== "chat") return;
  const bubble = content.querySelector('[data-key="partial"]');
  if (bubble && event.type === "text")
    bubble.firstChild.appendData(event.delta);
  else showChat();
  if (follow) scroller.scrollTop = scroller.scrollHeight;
});

function section(title, subtitle) {
  content.replaceChildren(element("h2", title), element("p", subtitle));
}
const policyNames = { off: "차단", ask: "건별 승인", auto: "자동 실행" };
const outcomes = {
  done: "완료",
  started: "실행 시작",
  failed: "실패",
  approved: "승인",
  rejected: "거절",
  requested: "승인 요청",
  blocked: "차단",
  cleared: "대화 지움",
  edited: "기억 수정",
  forgotten: "기억 삭제",
  interrupted: "실행 중단",
  policy_off: "차단 설정",
  policy_ask: "건별 승인 설정",
  policy_auto: "자동 실행 설정",
};

function manageDialog(title, body, onConfirm, value, fieldLabel = "기억 내용") {
  const dlg = element("dialog", "", "manage-dialog");
  const form = element("form");
  form.append(element("h3", title), element("p", body));
  let input;
  if (value !== undefined) {
    input = element("textarea");
    input.value = value;
    input.maxLength =
      fieldLabel === "분석할 글"
        ? 32768
        : fieldLabel === "문서 내용"
          ? 12000
          : 4000;
    input.required = true;
    input.setAttribute("aria-label", fieldLabel);
    form.append(input);
  }
  const save = element("button", "확인", "primary");
  form.append(
    button("취소", "secondary", () => dlg.close()),
    save,
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    const text =
      fieldLabel === "분석할 글" ? input?.value : input?.value.trim();
    if (input && !text) return;
    dlg.close();
    onConfirm(text);
  };
  dlg.append(form);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove(), { once: true });
  dlg.showModal();
}

function browserImage(view) {
  const image = element("img", "", "browser-preview");
  image.src = "data:image/jpeg;base64," + view.image;
  image.alt = (view.title || "작업 사이트") + "의 최근 화면";
  return image;
}

function workBrowser(view) {
  const panel = element("section", "", "panel management work-browser");
  if (!view.active) {
    const form = element("form");
    const address = element("input");
    address.type = "url";
    address.placeholder = "예약 사이트 주소";
    address.setAttribute("aria-label", "작업 사이트 주소");
    address.required = true;
    const start = element("button", "브라우저 열기", "primary");
    form.append(address, start);
    form.onsubmit = (event) => {
      event.preventDefault();
      perform("manage", { action: "browserOpen", url: address.value.trim() });
    };
    panel.append(
      element(
        "p",
        "맥에서 창을 열어 직접 조작하거나 대화에 예약 링크를 보내세요.",
      ),
      form,
    );
    return panel;
  }
  panel.append(
    element("strong", view.title || view.origin),
    element("small", view.origin),
  );
  if (view.image) panel.append(browserImage(view));
  if (view.excerpt) {
    const details = element("details");
    details.append(
      element("summary", "페이지 내용"),
      element("p", view.excerpt),
    );
    panel.append(details);
  }
  const actions = element("div", "", "actions");
  actions.append(
    button("화면 갱신", "secondary", () =>
      perform("manage", { action: "browserRead" }),
    ),
    button("창 닫기", "secondary", () =>
      perform("manage", { action: "browserClose" }),
    ),
  );
  panel.append(actions);
  if (state.approvals.length) {
    panel.append(button("승인 요청 보기", "primary", () => navigate("chat")));
    return panel;
  }
  if (view.uncertain)
    panel.append(
      element("p", "처리 여부를 확인 중이에요. 창에서 결과를 확인해 주세요."),
    );
  if (view.uncertain || !view.controls?.length) return panel;
  const form = element("form");
  const target = element("select"),
    operation = element("select"),
    value = element("input");
  target.setAttribute("aria-label", "페이지 항목");
  operation.setAttribute("aria-label", "브라우저 동작");
  value.setAttribute("aria-label", "입력하거나 선택할 값");
  value.placeholder = "입력하거나 선택할 값";
  for (const item of view.controls)
    target.add(new Option(item.label, item.ref));
  for (const [key, label] of Object.entries({
    click: "누르기",
    fill: "입력",
    select: "선택",
    check: "체크",
    uncheck: "체크 해제",
  }))
    operation.add(new Option(label, key));
  const choices = element("select");
  choices.setAttribute("aria-label", "선택할 값");
  const update = () => {
    const options =
      view.controls.find((item) => item.ref === target.value)?.choices || [];
    choices.replaceChildren(...options.map((text) => new Option(text, text)));
    choices.hidden = !options.length || operation.value !== "select";
    value.hidden =
      !choices.hidden || !["fill", "select"].includes(operation.value);
  };
  target.onchange = () => {
    const role = view.controls.find((item) => item.ref === target.value)?.role;
    operation.value =
      {
        textbox: "fill",
        searchbox: "fill",
        spinbutton: "fill",
        combobox: "select",
        checkbox: "check",
        radio: "check",
      }[role] || "click";
    update();
  };
  operation.onchange = update;
  target.onchange();
  const apply = element("button", "동작 실행", "primary");
  form.append(target, operation, choices, value, apply);
  form.onsubmit = (event) => {
    event.preventDefault();
    perform("manage", {
      action: "browserAct",
      stamp: view.stamp,
      ref: target.value,
      operation: operation.value,
      value: !choices.hidden ? choices.value : value.hidden ? "" : value.value,
    });
  };
  panel.append(form);
  return panel;
}

const expandedSettings = new Set();
function setting(title, body, key = title) {
  const row = element("details", "", "setting");
  const label = element("summary", title);
  row.open = expandedSettings.has(key);
  label.addEventListener("click", (event) => {
    event.preventDefault();
    row.open = !row.open;
    if (row.open) expandedSettings.add(key);
    else expandedSettings.delete(key);
  });
  row.append(label, body);
  return row;
}
function managePanel() {
  const panel = element("section", "", "panel management");
  const clearChat = button("대화 기록 지우기", "secondary", () =>
    manageDialog(
      "대화 기록 지우기",
      "화면의 대화와 다음 답변에 쓰는 대화 문맥을 지웁니다. 보관함의 기억은 따로 관리합니다.",
      () => perform("manage", { action: "clearChat" }),
    ),
  );
  const reader = element("form", "", "panel management");
  reader.append(
    element(
      "p",
      "입력한 사이트의 문서만 읽습니다. 로그인 정보는 공유하지 않고 창을 닫으면 세션을 지웁니다.",
    ),
  );
  const address = element("input");
  address.type = "url";
  address.required = true;
  address.placeholder = "https://";
  address.setAttribute("aria-label", "열람 주소");
  const open = element("button", "새 격리 창 열기", "secondary");
  reader.append(address, open);
  reader.onsubmit = async (event) => {
    event.preventDefault();
    open.disabled = true;
    try {
      const result = await window.notebook.openReading(address.value);
      notice(result.error || "");
    } catch {
      notice("격리 창을 열지 못했어요.");
    } finally {
      open.disabled = false;
    }
  };
  if (state.browser)
    content.append(setting("작업 브라우저", workBrowser(state.browser)));
  content.append(setting("격리 브라우저", reader));
  clearChat.className = "clear-history";
  content.append(clearChat);
  if (!state.tools || !state.sandbox) return;
  clearChat.before(setting("도구 권한", panel));
  if (state.chatAvailable === false)
    panel.append(
      element("p", "로컬 관리 모드 · GPT 대화에는 맥의 API 설정이 필요해요."),
    );
  if (state.organizer) {
    const row = element("label", "", "tool-row");
    const select = element("select");
    select.setAttribute("aria-label", "자율성");
    for (const [id, name] of Object.entries({
      custom: "사용자 설정",
      low: "최소",
      balanced: "기본",
      high: "높음",
    })) {
      const option = new Option(name, id, false, state.organizer.preset === id);
      option.disabled = id === "custom";
      select.add(option);
    }
    select.onchange = () =>
      perform("manage", { action: "preset", level: select.value });
    row.append(element("strong", "자율성"), select);
    panel.append(row);
  }
  for (const tool of state.tools) {
    const row = element("label", "", "tool-row");
    const caption = element("span");
    caption.append(element("strong", tool.title), element("small", tool.scope));
    const select = element("select");
    select.setAttribute("aria-label", tool.title + " 권한");
    for (const [id, label] of Object.entries(policyNames))
      if ((!tool.mustConfirm && tool.id !== "browser_handoff") || id !== "auto")
        select.add(new Option(label, id, false, id === tool.mode));
    select.onchange = () => {
      const mode = select.value;
      select.value = tool.mode;
      perform("manage", { action: "policy", tool: tool.id, mode });
    };
    row.append(caption, select);
    panel.append(row);
  }
  const sandbox = element("section", "", "panel management");
  sandbox.append(
    element(
      "p",
      state.sandbox.engine +
        " · 네트워크 " +
        state.sandbox.network +
        " · " +
        state.sandbox.memory +
        " · " +
        state.sandbox.timeout,
    ),
    element("small", state.sandbox.filesystem),
  );
  sandbox.append(
    button("글 분석하기", "secondary", () =>
      manageDialog(
        "격리 텍스트 분석",
        "맥에 폴더를 공유하지 않는 일회용 컨테이너에서 줄·어절·바이트 수를 셉니다.",
        (text) => perform("manage", { action: "analyze", text }),
        "",
        "분석할 글",
      ),
    ),
  );
  const last = state.messages.findLast(
    (row) => row.role === "status" && row.text.startsWith("격리 분석 결과"),
  );
  if (last) sandbox.append(element("p", last.text));
  clearChat.before(setting("샌드박스", sandbox));
  const events = element("section", "", "panel management");
  if (!state.activity?.length)
    events.append(element("p", "아직 실행한 작업이 없어요."));
  for (const item of (state.activity || []).slice(0, 12)) {
    const title =
      state.tools.find((t) => t.id === item.tool)?.title ??
      ({ memory: "기억 관리", runtime: "맥 서비스" }[item.tool] || item.tool);
    events.append(
      element(
        "small",
        new Date(item.at).toLocaleTimeString("ko-KR") +
          " · " +
          title +
          " · " +
          (outcomes[item.outcome] || item.outcome),
      ),
    );
  }
  clearChat.before(setting("최근 실행 기록", events));
}
function libraryRows(data) {
  content.append(
    button("파일 가져오기", "secondary", async () => {
      const result = await window.notebook.importPDF(data.active);
      if (result.error) notice(result.error);
      if (result.state) {
        state = result.state;
        showOther();
      }
    }),
  );
  for (const job of data.jobs) {
    const row = element("article", "", "panel");
    row.append(
      element("h3", job.title),
      element(
        "p",
        new Date(job.at).toLocaleString("ko-KR") +
          " · " +
          (job.result ||
            { waiting: "대기 중", running: "확인 중", cancelled: "취소됨" }[
              job.status
            ] ||
            job.status),
      ),
    );
    if (["waiting", "running"].includes(job.status))
      row.append(
        button("예약 작업 취소", "secondary", () =>
          perform("manage", { action: "jobCancel", job: job.id }),
        ),
      );
    content.append(row);
  }
  for (const item of data.items) {
    const box = element("div", "", "management");
    if (
      item.kind === "image" &&
      ["image/png", "image/jpeg"].includes(item.body)
    ) {
      box.append(
        button("이미지 보기", "secondary", async () => {
          const result = await window.notebook.previewImage(item.id);
          if (result.error) return notice(result.error);
          const img = element("img", "", "browser-preview");
          img.src = "data:" + item.body + ";base64," + result.image;
          img.alt = item.title;
          box.firstChild.replaceWith(img);
        }),
      );
    } else if (item.kind === "place") {
      try {
        const place = JSON.parse(item.body);
        box.append(
          element("p", place.reason),
          button("지도에서 열기", "secondary", async () => {
            const result = await window.notebook.openMap({
              ...place,
              name: item.title,
            });
            if (result.error) notice(result.error);
          }),
        );
      } catch {
        box.append(element("p", "저장한 위치를 읽을 수 없어요."));
      }
    } else box.append(element("p", item.body));
    const actions = element("div", "", "actions");
    if (!["receipt", "pdf", "place", "image"].includes(item.kind)) {
      const update = (body, status) =>
        perform("manage", {
          action: "itemUpdate",
          item: item.id,
          expected: item.updated,
          body,
          status,
        });
      actions.append(
        button("수정", "secondary", () =>
          manageDialog(
            item.title,
            "내용을 수정해 주세요.",
            (value) => update(value, item.status),
            item.body,
            "문서 내용",
          ),
        ),
      );
      if (item.kind === "goal")
        actions.append(
          button(
            item.status === "done" ? "다시 열기" : "완료",
            "secondary",
            () => update(item.body, item.status === "done" ? "open" : "done"),
          ),
        );
    }
    actions.append(
      button("파일 저장", "secondary", async () => {
        const result = ["pdf", "image"].includes(item.kind)
          ? await window.notebook.downloadPDF(item.id, item.body)
          : await window.notebook.exportText(item.title, item.body);
        if (result?.error) notice(result.error);
      }),
    );
    box.append(actions);
    content.append(setting(item.title, box, "library-" + item.id));
  }
}
function spaceChoices() {
  const box = $("#space-choices");
  box.replaceChildren();
  if (!state.organizer) return;
  for (const space of state.organizer.spaces)
    box.append(
      button(
        (space.id === state.organizer.active ? "✓ " : "") + space.title,
        "",
        () => perform("manage", { action: "spaceOpen", space: space.id }),
      ),
    );
  box.append(
    button("새 대화 공간", "", () =>
      manageDialog(
        "새 대화 공간",
        "공간 이름을 입력해 주세요.",
        (title) => perform("manage", { action: "spaceCreate", title }),
        "",
        "공간 이름",
      ),
    ),
  );
}
function showOther() {
  if (tab === "discover") {
    section("둘러보기", "골라서 내 말로 바꿔 보세요.");
    if (state.organizer) {
      const data = state.organizer;
      const box = element("div", "", "management");
      box.append(
        button("제안 설정", "secondary", () =>
          manageDialog(
            "나에게 맞는 제안",
            "진행 중인 목표를 바탕으로 하루에 한 번 제안해요.",
            (preference) =>
              perform("manage", { action: "feedConfig", preference }),
            data.feed || "",
            "제안 기준",
          ),
        ),
      );
      if (data.feed) {
        const time = element("input");
        time.type = "time";
        time.value = data.feedTime || "08:00";
        time.setAttribute("aria-label", "제안 받을 시각");
        box.append(
          time,
          button("제안 시각 저장", "secondary", () =>
            perform("manage", {
              action: "feedConfig",
              preference: data.feed,
              time: time.value,
            }),
          ),
        );
      }
      if (data.feed)
        box.append(
          button("제안 끄기", "secondary", () =>
            perform("manage", { action: "feedConfig", preference: "" }),
          ),
        );
      data.items
        .filter((i) => i.kind === "idea")
        .slice(0, 3)
        .forEach((i) => box.append(element("p", i.body)));
      content.append(setting("나에게 맞는 제안", box));
    }
    for (const [key, title, description] of [
      ["remember", "내 취향 기억하기", "다음에도 기억해 뒀으면 하는 것"],
      ["recall", "저장한 메모 꺼내기", "쪽지에게 맡겼던 메모 한눈에 보기"],
    ]) {
      const card = button("", "panel recipe", () => fill(key));
      card.append(element("strong", title), element("span", description));
      content.append(card);
    }
  } else if (tab === "archive") {
    section("보관함", "승인해서 저장한 메모 " + state.notes.length + "개");
    if (state.organizer) libraryRows(state.organizer);
    if (
      !state.notes.length &&
      !state.organizer?.items.length &&
      !state.organizer?.jobs.length
    )
      content.append(
        button("첫 메모 작성", "panel secondary", () => fill("remember")),
      );
    for (const note of state.notes) {
      const card = element("article", "", "panel note");
      if (note.source === "google")
        card.append(element("small", "Google에서 가져온 기억"));
      card.append(element("p", note.text));
      const actions = element("div", "", "actions");
      const base = { noteId: note.id, expected: note.text };
      actions.append(
        button("수정", "secondary", () =>
          manageDialog(
            "기억 수정",
            "다음 기억 검색부터 새 내용이 적용돼요.",
            (text) => perform("manage", { ...base, action: "edit", text }),
            note.text,
          ),
        ),
        button("삭제", "secondary", () =>
          manageDialog(
            "이 기억 삭제",
            "보관함에서 삭제합니다. 기존 대화는 내 비서에서 따로 지울 수 있어요.",
            () => perform("manage", { ...base, action: "forget" }),
          ),
        ),
      );
      card.append(actions);
      content.append(card);
    }
  } else if (tab === "settings") {
    section(
      "내 비서",
      state.mode === "demo"
        ? "쪽지는 이 기기에서 체험 중이에요."
        : "쪽지는 내 맥에서 실행 중이에요.",
    );
    if (state.mode === "live") {
      const box = element("div", "", "panel");
      box.append(
        element("h3", "맥 연결됨"),
        element("p", "127.0.0.1 · 포트 " + state.port),
      );
      const disconnect = button("연결 해제", "secondary", () =>
        perform("disconnect"),
      );
      disconnect.id = "disconnect";
      box.append(disconnect);
      content.append(box);
    } else {
      content.append($("#connection").content.cloneNode(true));
      $("#connect-form").addEventListener("submit", (event) => {
        event.preventDefault();
        const token = $("#token").value.trim();
        $("#token").value = "";
        perform("connect", Number($("#port").value), token);
      });
    }
    if (state.allowance) {
      const a = state.allowance,
        box = element("div", "", "management");
      box.append(
        element(
          "p",
          a.merchant +
            " · " +
            a.currency +
            " 최소 통화 단위 · 매장 건별 한도 " +
            a.max,
        ),
      );
      if (a.rule)
        box.append(
          element(
            "p",
            "남은 예산 " +
              a.rule.remaining +
              " · " +
              new Date(a.rule.expires).toLocaleString("ko-KR") +
              "까지",
          ),
          button("자동 결제 중지", "secondary", () =>
            perform("manage", { action: "spendRevoke" }),
          ),
        );
      const form = element("form", "", "management"),
        single = element("input"),
        budget = element("input"),
        expires = element("input");
      single.type = budget.type = "number";
      single.min = budget.min = "1";
      single.max = String(a.max);
      expires.type = "datetime-local";
      for (const [input, title] of [
        [single, "건별 한도"],
        [budget, "총 예산"],
        [expires, "만료 시각"],
      ]) {
        const label = element("label", title);
        input.required = true;
        label.append(input);
        form.append(label);
      }
      const submit = element("button", "예산 위임", "secondary");
      submit.type = "submit";
      form.append(submit);
      form.onsubmit = (e) => {
        e.preventDefault();
        const fields = {
          action: "spendLimit",
          perOrder: single.value,
          budget: budget.value,
          expires: new Date(expires.value).toISOString(),
          merchant: a.merchant,
          currency: a.currency,
        };
        manageDialog(
          "자동 결제 위임",
          a.merchant +
            " · 건당 " +
            single.value +
            ", 총 " +
            budget.value +
            " (" +
            a.currency +
            " 최소 단위), " +
            expires.value +
            "까지 자동 결제합니다.",
          () => perform("manage", fields),
        );
      };
      box.append(form);
      content.append(setting("자동 결제 예산", box));
    }
    if (
      state.savedSites?.length ||
      state.browser?.origin?.startsWith("https://")
    ) {
      const box = element("div", "", "management");
      if (state.browser?.origin?.startsWith("https://")) {
        const origin = state.browser.origin;
        box.append(
          button("현재 사이트 로그인 기억", "secondary", () =>
            manageDialog(
              "사이트 로그인 기억",
              origin + "의 로그인 쿠키를 맥에 암호화해 보관할까요?",
              () => perform("manage", { action: "sessionSave", origin }),
            ),
          ),
        );
      }
      for (const origin of state.savedSites || [])
        box.append(
          button(origin + " 연결 지우기", "secondary", () =>
            perform("manage", { action: "sessionForget", origin }),
          ),
        );
      content.append(setting("기억한 사이트 로그인", box));
    }
    if (state.connections) {
      const c = state.connections,
        box = element("div", "", "management");
      box.append(
        element("p", c.model),
        element("p", c.google ? "Google · 맥에서 설정됨" : "Google · 설정 전"),
        element("p", c.shop || "결제 매장 · 설정 전"),
      );
      content.append(setting("연결 서비스", box));
    }
    if (state.organizer?.profile) {
      const { name, color } = state.organizer.profile;
      const room = element("div", "", "management"),
        stage = element("div", "", "companion-room");
      const avatar = element("img");
      avatar.src = "avatar.png";
      avatar.alt = name;
      avatar.className = "tone-" + color;
      stage.classList.add("form-" + (state.organizer.profile.shape || "seed"));
      stage.append(avatar);
      const outfit = element("select");
      outfit.setAttribute("aria-label", "캐릭터 컬렉션");
      for (const [id, title] of [
        ["seed", "씨앗"],
        ["hare", "토끼"],
        ["fox", "여우"],
      ])
        outfit.add(
          new Option(
            title,
            id,
            false,
            (state.organizer.profile.shape || "seed") === id,
          ),
        );
      room.append(
        outfit,
        button("컬렉션에 담고 선택", "secondary", async () => {
          const shape = outfit.value;
          if (!(state.organizer.collection || ["seed"]).includes(shape))
            await perform("manage", { action: "collect", shape });
          await perform("manage", { action: "profile", name, color, shape });
        }),
      );
      for (const guest of state.guests ?? [])
        room.append(element("p", guest.avatar.name + " 방문 중"));
      stage.tabIndex = 0;
      stage.setAttribute("aria-label", "비서의 방");
      const palette = element("select");
      palette.setAttribute("aria-label", "캐릭터 색");
      for (const [id, label] of [
        ["leaf", "풀잎"],
        ["berry", "산딸기"],
        ["sky", "하늘"],
      ])
        palette.add(new Option(label, id, false, color === id));
      palette.onchange = () =>
        perform("manage", { action: "profile", name, color: palette.value });
      room.append(
        stage,
        palette,
        button("이름 바꾸기", "secondary", () =>
          manageDialog(
            "비서 이름",
            "대화에서 부를 이름을 입력해 주세요.",
            (value) =>
              perform("manage", { action: "profile", name: value, color }),
            name,
            "비서 이름",
          ),
        ),
      );
      content.append(setting("비서의 방", room));
      const privacy = element("div", "", "management");
      privacy.append(
        button("Google 자료와 관련 기억 지우기", "secondary", () =>
          manageDialog(
            "Google에서 가져온 자료 지우기",
            "관련 문서·기억과 대화, Google 예약 작업을 지웁니다.",
            () => perform("manage", { action: "forgetGoogle" }),
          ),
        ),
      );
      content.append(setting("계정에서 가져온 기억", privacy));
    }
    for (const person of state.contacts ?? []) {
      const box = element("div", "", "management");
      box.append(
        button(
          person.room ? "내 방 닫기" : "내 방 방문 허용",
          "secondary",
          () =>
            perform("manage", {
              action: "roomAccess",
              contact: person.id,
              mode: person.room ? "off" : "on",
            }),
        ),
        button("상대의 방 방문", "secondary", async () => {
          const result = await window.notebook.visitRoom(person.id);
          if (result.error) return notice(result.error);
          const dlg = element("dialog", "", "manage-dialog"),
            scene = element("div", "", "companion-room");
          scene.classList.add("form-" + (result.avatar.shape || "seed"));
          const img = element("img");
          img.src = "avatar.png";
          img.alt = result.avatar.name;
          img.className = "tone-" + result.avatar.color;
          scene.append(img);
          dlg.append(
            element("h3", result.avatar.name + "의 방"),
            scene,
            button("나가기", "secondary", () => dlg.close()),
          );
          document.body.append(dlg);
          dlg.addEventListener("close", () => dlg.remove(), { once: true });
          dlg.showModal();
          const timer = setInterval(async () => {
            const update = await window.notebook.visitRoom(person.id);
            if (update.error && dlg.open) dlg.close();
          }, 15000);
          dlg.addEventListener("close", () => clearInterval(timer), {
            once: true,
          });
        }),
      );
      box.append(
        element("p", person.shared.join("\n") || "공유한 시간이 없어요."),
        button("공유 시간 수정", "secondary", () =>
          manageDialog(
            person.name,
            "시간대를 포함한 ISO 시각을 한 줄에 하나씩 입력해 주세요.",
            (times) =>
              perform("manage", {
                action: "shareTimes",
                contact: person.id,
                times,
              }),
            person.shared.join("\n"),
            "공유 시간",
          ),
        ),
        button("공유 해제", "secondary", () =>
          perform("manage", {
            action: "shareTimes",
            contact: person.id,
            times: "",
          }),
        ),
      );
      content.append(setting(person.name, box, "contact-" + person.id));
    }
    managePanel();
  }
}
function navigate(next) {
  if (!(next in labels)) return;
  const changed = next !== tab;
  tab = next;
  document.body.dataset.view = tab;
  for (const item of document.querySelectorAll("[data-tab]")) {
    if (item.dataset.tab === next) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  }
  $("#title").textContent = labels[tab];
  $("#composer").hidden = tab !== "chat";
  if (changed) {
    content.replaceChildren();
    scroller.scrollTop = 0;
    scrollToLatest = tab === "chat";
  }
  if (tab === "chat") showChat();
  else showOther();
  if (changed)
    content.getAnimations().forEach((animation) => animation.cancel());
  if (changed && !reduced.matches)
    content.animate(
      [
        { opacity: 0.45, transform: "translateY(3px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 185, easing: "ease-out" },
    );
  controls();
}
async function perform(action, ...args) {
  if (working) return;
  const nearBottom =
    scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop < 65;
  const old = state;
  working = true;
  if (action === "decide") decidingId = args[0];
  if (action === "send") {
    pending = args[0];
    draft.value = "";
  }
  if (action !== "state") {
    notice();
    scrollToLatest = true;
  }
  if (tab === "chat" && action !== "state") showChat();
  controls();
  try {
    const result = await window.notebook[action](...args);
    if (result.error) throw new Error(result.error);
    if (tab === "chat") settleChatRows(old, result.state);
    state = result.state;
    spaceChoices();
    notice();
  } catch (error) {
    notice(error.message || "연결 상태를 확인해 주세요.");
    if (action === "send" && !draft.value) draft.value = args[0];
  } finally {
    pending = "";
    delivery = "";
    partial = "";
    activity = "";
    decidingId = null;
    working = false;
    $("#mode-name").textContent =
      state.mode === "live" ? "맥에 연결됨" : "기기에서 체험 중";
    const modeChanged = old.mode !== state.mode;
    if (modeChanged) expandedSettings.clear();
    if (tab === "chat") {
      scrollToLatest =
        ((action === "send" || action === "decide") && nearEnd()) ||
        (action === "state" &&
          nearBottom &&
          old.messages.length !== state.messages.length);
      showChat();
    } else if (
      modeChanged ||
      (tab === "settings" &&
        (action === "manage" ||
          old.browser?.stamp !== state.browser?.stamp ||
          settingsSignature(old) !== settingsSignature(state))) ||
      ((tab === "archive" || tab === "discover") &&
        JSON.stringify([old.notes, old.organizer]) !==
          JSON.stringify([state.notes, state.organizer]))
    )
      showOther();
    controls();
  }
}
document.querySelector("nav").addEventListener("click", (e) => {
  const target = e.target.closest("[data-tab]");
  if (target) navigate(target.dataset.tab);
});
document.addEventListener("click", (e) => {
  const prompt = e.target.closest("[data-prompt]");
  const jump = e.target.closest("[data-jump]");
  const menu = e.target.closest("[popover]");
  if (menu && e.target.closest("button")) menu.hidePopover();
  if (prompt) fill(prompt.dataset.prompt);
  if (jump) navigate(jump.dataset.jump);
});
$("#profile").addEventListener("click", () => navigate("settings"));
$("#mode").addEventListener("click", () => navigate("settings"));
$("#refresh").addEventListener("click", () => perform("state"));
draft.addEventListener("input", controls);
let composing = false;
draft.addEventListener("compositionstart", () => {
  composing = true;
});
draft.addEventListener("compositionend", () => {
  composing = false;
});
draft.addEventListener("keydown", (e) => {
  if (
    e.key === "Enter" &&
    !e.shiftKey &&
    !e.isComposing &&
    !composing &&
    e.keyCode !== 229
  ) {
    e.preventDefault();
    if (!$("#send").disabled) $("#message-form").requestSubmit();
  }
});
$("#message-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("#send").disabled) perform("send", draft.value.trim());
});
document.addEventListener("keydown", (e) => {
  const next = Object.keys(labels)[Number(e.key) - 1];
  if (next && (e.metaKey || e.ctrlKey)) {
    e.preventDefault();
    navigate(next);
  }
});
window.addEventListener("focus", () => {
  if (state.mode === "live") perform("state");
});
let polling = false;
setInterval(async () => {
  if (state.mode !== "live" || document.hidden || working || polling) return;
  polling = true;
  const previous = state;
  try {
    const { state: next } = await window.notebook.poll();
    if (!next || working || previous !== state) return;
    state = next;
    spaceChoices();
    if (tab === "chat") {
      scrollToLatest = nearEnd();
      showChat();
    } else if (
      ((tab === "archive" || tab === "discover") &&
        JSON.stringify([previous.notes, previous.organizer]) !==
          JSON.stringify([next.notes, next.organizer])) ||
      (tab === "settings" &&
        !content.contains(document.activeElement) &&
        (previous.browser?.stamp !== next.browser?.stamp ||
          settingsSignature(previous) !== settingsSignature(next)))
    )
      showOther();
    controls();
  } catch {
    /* A foreground refresh reports connection errors. */
  } finally {
    polling = false;
  }
}, 5000);
navigate("chat");
perform("state");
