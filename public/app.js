
async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

/* HELPERS */
function show(id) {
  const element = document.getElementById(id);
  if (element) element.hidden = false;
}

function hide(id) {
  const element = document.getElementById(id);
  if (element) element.hidden = true;
}

function normalizeType(type) {
  return String(type || "FREE").trim().toUpperCase();
}

/* THEME */
function updateSubscription(type) {
  const premium = normalizeType(type) === "PREMIUM";

  document.body.classList.toggle("premium-theme", premium);

  const badge = document.getElementById("subscriptionBadge");

  if (badge) {
    badge.textContent = premium ? "PREMIUM GOLD" : "FREE";
    badge.className = premium
      ? "plan-badge plan-premium"
      : "plan-badge plan-free";
  }
}

/* PAGES */
function showLogin() {
  document.body.classList.remove("premium-theme");

  show("loginPage");
  hide("dashboard");
  hide("adminPanel");
}

function showDashboard(type) {
  updateSubscription(type);

  hide("loginPage");
  show("dashboard");
  hide("adminPanel");
}

function showAdminPanel() {
  document.body.classList.remove("premium-theme");

  hide("loginPage");
  hide("dashboard");
  show("adminPanel");
}

/* LOGIN */
document.getElementById("loginForm")
  ?.addEventListener("submit", async (event) => {
    event.preventDefault();

    const message = document.getElementById("loginMessage");
    const key = document.getElementById("accessKey").value.trim();

    message.textContent = "Checking key...";

    try {
      /* ADMIN LOGIN */
      try {
        await api("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({ key })
        });

        message.textContent = "";
        showAdminPanel();
        await loadKeys();
        return;

      } catch (error) {
        // Try user login if admin login fails.
      }

      /* USER LOGIN */
      const data = await api("/api/unlock", {
        method: "POST",
        body: JSON.stringify({ key })
      });

      message.textContent = "";

      showDashboard(data.key_type || data.type || "FREE");

    } catch (error) {
      message.textContent =
        error.message || "Invalid or expired access key.";
    }
  });

/* LOGOUT */
async function logout() {
  try {
    await api("/api/logout", {
      method: "POST"
    });

    const input = document.getElementById("accessKey");
    if (input) input.value = "";

    showLogin();

  } catch (error) {
    alert(error.message);
  }
}

document.getElementById("logoutButton")
  ?.addEventListener("click", logout);

document.getElementById("adminLogout")
  ?.addEventListener("click", logout);

/* CREATE KEY */
document.getElementById("createKey")
  ?.addEventListener("click", async () => {

    const keyInput = document.getElementById("customKey");
    const typeInput = document.getElementById("keyType");
    const durationInput = document.getElementById("durationDays");

    const message = document.getElementById("adminActionMessage");
    const newKey = document.getElementById("newKey");
    const copyButton = document.getElementById("copyKey");

    const key = keyInput.value.trim();
    const type = normalizeType(typeInput.value);
    const durationDays = Number(durationInput.value);

    if (!key) {
      message.textContent = "Enter an access key.";
      return;
    }

    if (!["FREE", "PREMIUM"].includes(type)) {
      message.textContent = "Choose FREE or PREMIUM.";
      return;
    }

    if (
      !Number.isInteger(durationDays) ||
      durationDays < 1 ||
      durationDays > 3650
    ) {
      message.textContent =
        "Duration must be between 1 and 3650 days.";
      return;
    }

    message.textContent = "Creating key...";
    newKey.textContent = "";
    copyButton.hidden = true;

    try {
      const data = await api("/api/admin/keys", {
        method: "POST",
        body: JSON.stringify({
          key,
          type,
          durationDays
        })
      });

      newKey.textContent = data.key || key;
      copyButton.hidden = false;

      message.textContent =
        normalizeType(data.key_type || data.type) +
        " KEY CREATED SUCCESSFULLY!";

      keyInput.value = "";

      await loadKeys();

    } catch (error) {
      message.textContent = error.message;
    }
  });

/* COPY NEW KEY */
document.getElementById("copyKey")
  ?.addEventListener("click", async () => {

    const key = document.getElementById("newKey").textContent;
    const message = document.getElementById("adminActionMessage");

    try {
      await navigator.clipboard.writeText(key);
      message.textContent = "Key copied successfully!";
    } catch (error) {
      message.textContent = "Could not copy key.";
    }
  });

/* COPY ANY KEY */
async function copyText(value) {
  try {
    await navigator.clipboard.writeText(value);
    alert("Key copied successfully!");
  } catch (error) {
    alert("Could not copy key.");
  }
}

/* LOAD ADMIN KEYS */
async function loadKeys() {
  const keyList = document.getElementById("keyList");

  if (!keyList) return;

  keyList.textContent = "Loading keys...";

  try {
    const data = await api("/api/admin/keys");
    const keys = data.keys || [];

    keyList.replaceChildren();

    if (keys.length === 0) {
      keyList.textContent = "No keys found.";
      return;
    }

    keys.forEach((item) => {
      const row = document.createElement("div");
      row.className = "key-row";

      const info = document.createElement("div");
      info.className = "key-info";

      /* KEY */
      const keyTitle = document.createElement("strong");
      keyTitle.textContent =
        "KEY: " + (item.key || "غير متاح للمفاتيح القديمة");

      /* TYPE */
      const type = document.createElement("p");
      type.textContent = "TYPE: " + normalizeType(item.key_type);

      /* STATUS */
      const status = document.createElement("p");
      status.textContent = "STATUS: " + item.status;

      /* CREATED */
      const created = document.createElement("p");
      created.textContent = "CREATED: " +
        new Date(item.created_at).toLocaleString();

      /* EXPIRY */
      const expiry = document.createElement("p");
      expiry.textContent = item.expires_at
        ? "EXPIRES: " + new Date(item.expires_at).toLocaleString()
        : "EXPIRES: NEVER";

      info.append(
        keyTitle,
        type,
        status,
        created,
        expiry
      );

      /* BUTTONS */
      const buttons = document.createElement("div");
      buttons.className = "key-actions";

      if (item.key) {
        const copyButton = document.createElement("button");
        copyButton.type = "button";
        copyButton.textContent = "COPY KEY";

        copyButton.addEventListener("click", () => {
          copyText(item.key);
        });

        buttons.appendChild(copyButton);
      }

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "DELETE";

      deleteButton.addEventListener("click", async () => {
        if (!confirm("Are you sure you want to delete this key?")) {
          return;
        }

        try {
          await api(
            "/api/admin/keys/" + encodeURIComponent(item.id),
            { method: "DELETE" }
          );

          await loadKeys();

        } catch (error) {
          alert(error.message);
        }
      });

      buttons.appendChild(deleteButton);

      row.append(info, buttons);
      keyList.appendChild(row);
    });

  } catch (error) {
    keyList.textContent = error.message;
  }
}

/* DOWNLOAD */
document.getElementById("downloadButton")
  ?.addEventListener("click", () => {
    const message = document.getElementById("downloadMessage");

    if (message) {
      message.textContent = "Download link is not configured.";
    }
  });

/* CHECK LOGIN SESSION */
async function checkAccess() {
  try {
    const data = await api("/api/access");

    if (data.admin) {
      showAdminPanel();
      await loadKeys();

    } else if (data.access) {
      showDashboard(data.key_type || data.type || "FREE");

    } else {
      showLogin();
    }

  } catch (error) {
    showLogin();
  }
}

/* START */
checkAccess();
