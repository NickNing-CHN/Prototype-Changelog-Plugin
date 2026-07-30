(() => {
  const baseSnapshot = {
    initializing: false,
    currentPageId: "0:1",
    currentPageName: "商品管理",
    selection: {
      status: "valid",
      nodeId: "183:2048",
      name: "商品详情 · 报价信息",
      nodeType: "FRAME",
      pageName: "商品管理",
      ownerFrameId: "183:1901",
      ownerFrameName: "商品详情页",
      message: "当前选择有效",
    },
    form: {
      bodyText: "优化商品报价信息，并补充寄卖商品的结算状态展示。",
      linkTitle: "商品报价需求文档",
      linkUrl: "https://example.com/product-pricing",
      logNameMode: "frame",
      customLogName: "",
      archiveMode: "layer",
    },
    binding: {
      schemaVersion: "1",
      archiveKey: "preview-archive",
      sourceFileIdentity: "preview-source",
      sourceNodeId: "183:1901",
      sourceFrameName: "商品详情页",
      targetUrl:
        "https://www.figma.com/design/E6NEa5f8Oqo6f9lpJHJKvb/Untitled?node-id=1-87",
      targetFileKey: "E6NEa5f8Oqo6f9lpJHJKvb",
      targetNodeId: "1:87",
      targetFileName: "Untitled",
      createdAt: "2026-07-23T09:00:00.000Z",
      updatedAt: "2026-07-23T09:00:00.000Z",
    },
    pageUpdateLogBinding: {
      schemaVersion: "1",
      pageId: "0:1",
      pageName: "商品管理",
      nodeId: "205:1001",
      nodeName: "Page Update Log",
      targetUrl:
        "https://www.figma.com/design/preview-source/Prototype?node-id=205-1001",
      targetFileKey: "preview-source",
      createdAt: "2026-07-23T09:00:00.000Z",
      updatedAt: "2026-07-23T09:00:00.000Z",
    },
    pageUpdateLogAutoStatus: "idle",
    projectUpdateLogBinding: {
      schemaVersion: "1",
      pageId: "0:99",
      pageName: "Change Log",
      nodeId: "205:2001",
      nodeName: "Page Update Log",
      targetUrl:
        "https://www.figma.com/design/preview-source/Prototype?node-id=205-2001",
      targetFileKey: "preview-source",
      createdAt: "2026-07-24T09:00:00.000Z",
      updatedAt: "2026-07-24T09:00:00.000Z",
    },
    projectUpdateLogAutoStatus: "idle",
    componentUpdate: {
      status: "idle",
      changedLabels: [],
    },
    settings: {
      changelogProjectUrl:
        "https://www.figma.com/design/E6NEa5f8Oqo6f9lpJHJKvb/Untitled",
    },
    wecomRobots: [
      {
        id: "preview-robot",
        name: "默认群机器人",
        webhookUrl:
          "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=preview",
      },
    ],
    wecomSending: false,
    wecomSelection: {
      status: "valid",
      count: 2,
      names: ["商品详情页", "商品报价弹窗"],
      message: "已选择 2 条更新记录",
    },
    figmaCurrentUser: {
      status: "available",
      name: "Nick Ning",
      pluginId: "1662367851047542867",
    },
    candidates: [],
    targetBindingRequired: false,
    stage: "editing",
    openingTarget: false,
    notice: "已找到该原型页面上次关联的 Change Log 目标。",
  };

  let currentState = "bound";
  let initialChangelogForm;

  function snapshotFor(state) {
    const snapshot = structuredClone(baseSnapshot);
    if (state === "unbound") {
      delete snapshot.binding;
      delete snapshot.pageUpdateLogBinding;
      delete snapshot.notice;
    }
    if (state === "ready") {
      snapshot.stage = "ready-to-copy";
      snapshot.notice = "归档内容已在 1.2 秒内生成。";
    }
    if (state === "invalid") {
      snapshot.selection = {
        status: "none",
        message: "请在原型 Frame 内选择需要归档的任意局部图层",
      };
      snapshot.wecomSelection = {
        status: "none",
        count: 0,
        names: [],
        message: "请选择一条或多条需要发布的更新记录",
      };
      delete snapshot.binding;
      delete snapshot.pageUpdateLogBinding;
      delete snapshot.notice;
    }
    if (state === "generating") {
      snapshot.stage = "generating";
      delete snapshot.notice;
    }
    if (state === "auto-missing") {
      delete snapshot.pageUpdateLogBinding;
      delete snapshot.notice;
      snapshot.pageUpdateLogAutoStatus = "not-found";
    }
    if (state === "initial-ready") {
      delete snapshot.binding;
      snapshot.stage = "ready-to-copy";
      snapshot.temp = {
        schemaVersion: "1",
        nodeId: "300:1",
        sourceFileIdentity: "preview-source",
        contentNodeId: "183:1901",
        contentNodeName: "商品详情页",
        sourceNodeId: "183:1901",
        sourceFrameName: "商品详情页",
        logFrameName:
          initialChangelogForm?.logNameMode === "custom"
            ? initialChangelogForm.customLogName
            : "商品详情页",
        targetUrl:
          "https://www.figma.com/design/E6NEa5f8Oqo6f9lpJHJKvb/Untitled",
        archiveKey: "preview-initial",
        createdAt: "2026-07-24T10:00:00.000Z",
        bodyText:
          initialChangelogForm?.bodyText ?? "初始版本",
        insertUpdateLogs:
          initialChangelogForm?.insertUpdateLogs ?? false,
        kind: "initial-container",
      };
    }
    if (state === "component-update") {
      snapshot.componentUpdate = {
        status: "update-available",
        changedLabels: ["Change Log", "PageUpdateLogDetail"],
      };
      snapshot.notice = "发现 2 个组件更新，请确认后更新";
    }
    if (state === "configuration-missing") {
      delete snapshot.pageUpdateLogBinding;
      delete snapshot.projectUpdateLogBinding;
      delete snapshot.settings.changelogProjectUrl;
      delete snapshot.notice;
    }
    return snapshot;
  }

  function sendSnapshot() {
    window.postMessage(
      {
        pluginMessage: {
          type: "SNAPSHOT",
          snapshot: snapshotFor(currentState),
        },
      },
      "*",
    );
  }

  document.body.classList.add("standalone-review");
  document.body.insertAdjacentHTML(
    "afterbegin",
    `
      <aside class="review-controls" aria-label="预览状态">
        <strong>独立 HTML 标注页</strong>
        <span>直接框选插件元素进行标注</span>
        <div class="review-buttons">
          <button type="button" data-review-state="bound" aria-pressed="true">已关联</button>
          <button type="button" data-review-state="unbound" aria-pressed="false">未关联</button>
          <button type="button" data-review-state="ready" aria-pressed="false">待复制</button>
          <button type="button" data-review-state="invalid" aria-pressed="false">未选择</button>
          <button type="button" data-review-state="generating" aria-pressed="false">生成中</button>
          <button type="button" data-review-state="auto-missing" aria-pressed="false">自动未找到</button>
          <button type="button" data-review-state="initial-ready" aria-pressed="false">初始待复制</button>
          <button type="button" data-review-state="component-update" aria-pressed="false">组件有更新</button>
          <button type="button" data-review-state="configuration-missing" aria-pressed="false">配置未完成</button>
        </div>
      </aside>
    `,
  );

  const style = document.createElement("style");
  style.textContent = `
    body.standalone-review {
      min-width: 760px;
      min-height: 760px;
      background: #ececec;
    }
    .standalone-review #app {
      position: relative;
      width: 388px;
      height: 660px;
      margin: 48px 0 48px calc(50% - 194px);
      overflow: auto;
      border: 1px solid #c9c9c9;
      border-radius: 10px;
      background: var(--bg);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.13);
    }
    .standalone-review .topbar {
      position: sticky;
    }
    .standalone-review .footer {
      left: calc(50% - 194px);
      right: auto;
      bottom: calc(50% - 330px);
      width: 388px;
      border-radius: 0 0 10px 10px;
    }
    .standalone-review .sheet-backdrop {
      inset: calc(50% - 330px) auto auto calc(50% - 194px);
      width: 388px;
      height: 660px;
      border-radius: 10px;
    }
    .standalone-review .bottom-sheet {
      right: auto;
      bottom: calc(50% - 330px);
      left: calc(50% - 194px);
      width: 388px;
      border-radius: 12px 12px 10px 10px;
    }
    .review-controls {
      position: fixed;
      top: 48px;
      left: calc(50% + 220px);
      z-index: 20;
      display: grid;
      width: 190px;
      gap: 6px;
      padding: 12px;
      border: 1px solid #d0d0d0;
      border-radius: 8px;
      background: #fff;
      color: #1e1e1e;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
      font: 12px/1.45 Inter, sans-serif;
    }
    .review-controls span {
      color: #6b6b6b;
    }
    .review-buttons {
      display: grid;
      gap: 5px;
      margin-top: 5px;
    }
    .review-buttons button {
      min-height: 30px;
      border: 1px solid #d0d0d0;
      border-radius: 5px;
      background: #fff;
      color: #1e1e1e;
      cursor: pointer;
    }
    .review-buttons button[aria-pressed="true"] {
      border-color: #0d99ff;
      background: #e8f4ff;
      color: #0969a8;
    }
  `;
  document.head.appendChild(style);

  document
    .querySelectorAll("[data-review-state]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        currentState = button.dataset.reviewState;
        document
          .querySelectorAll("[data-review-state]")
          .forEach((item) => {
            item.setAttribute(
              "aria-pressed",
              String(item === button),
            );
          });
        sendSnapshot();
      });
    });

  window.addEventListener("message", (event) => {
    const message = event.data?.pluginMessage;
    if (message?.type === "UI_READY") sendSnapshot();
    if (message?.type === "GENERATE") {
      currentState = "ready";
      sendSnapshot();
    }
    if (message?.type === "AUTO_BIND_PAGE_UPDATE_LOG") {
      currentState = "auto-missing";
      sendSnapshot();
    }
    if (message?.type === "CREATE_CHANGELOG_CONTAINER") {
      initialChangelogForm = message.form;
      currentState = "initial-ready";
      sendSnapshot();
    }
  });

  sendSnapshot();
})();
