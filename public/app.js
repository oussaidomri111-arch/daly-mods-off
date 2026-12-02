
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

/* PAGE CONTROL */
function show(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = false;
}

function hide(id) {
  const el = document.getElementById(id);
  if (el) el.hidden = true;
}

function setTheme(type) {
  const isPremium = String(type || "").toUpperCase() === "PREMIUM";
  document.body.classList.toggle("premium-theme", isPremium);
}

function showLogin() {
  setTheme("FREE");
  show("loginPage");
  hide("dashboard");
  hide("adminPanel");
}

function showDashboard(type) {
  setTheme(type);
  hide("loginPage");
  show("dashboard");
  hide("adminPanel");
}

function showAdminPanel() {
  setTheme("FREE");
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
      try {
        await api("/api/admin/login", {
          method: "POST",
          body: JSON.stringify({ key })
        });

        message.textContent = "";
        showAdminPanel();
        loadKeys();
        return;
      } catch (error) {
        // Try normal user key.
      }

      const data = await api("/api/unlock", {
        method: "POST",
        body: JSON.stringify({ key })
      });

      message.textContent = "";
      showDashboard(data.key_type || data.type || "FREE");

    } catch (error) {
      message.textContent = "Invalid or expired access key.";
    }
  });

/* LOGOUT */
async function logout() {
  try {
    await api("/api/logout", {
      method: "POST"
    });

    showLogin();
    document.getElementById("accessKey").value = "";

  } catch (error) {
    alert("Logout failed: " + error.message);
  }
}

document.getElementById("logoutButton")
  ?.addEventListener("click", logout);

document.getElementById("adminLogout")
  ?.addEventListener("click", logout);

/* CREATE FREE / PREMIUM KEY */
document.getElementById("createKey")
  ?.addEventListener("click", async () => {
    const keyInput = document.getElementById("customKey");
    const typeInput = document.getElementById("keyType");
    const durationInput = document.getElementById("durationDays");

    const message = document.getElementById("adminActionMessage");
    const newKey = document.getElementById("newKey");
    const copyButton = document.getElementById("copyKey");

    const key = keyInput.value.trim();
    const type = typeInput.value.trim().toUpperCase();
    const durationDays = Number(durationInput.value);

    if (!key) {
      message.textContent = "Enter an access key.";
      return;
    }

    if (!["FREE", "PREMIUM"].includes(type)) {
      message.textContent = "Choose FREE or PREMIUM.";
      return;
    }

    if (!Number.isInteger(durationDays) ||
        durationDays < 1 ||
        durationDays > 3650) {
      message.textContent = "Enter a duration between 1 and 3650 days.";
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

      newKey.textContent = data.key;
      copyButton.hidden = false;
      message.textContent = type + " KEY CREATED SUCCESSFULLY!";

      keyInput.value = "";
      loadKeys();

    } catch (error) {
      message.textContent = error.message;
    }
  });

/* COPY KEY */
document.getElementById("copyKey")
  ?.addEventListener("click", async () => {
    const key = document.getElementById("newKey").textContent;
    const message = document.getElementById("adminActionMessage");

    try {
      await navigator.clipboard.writeText(key);
      message.textContent = "Key copied!";
    } catch (error) {
      message.textContent = "Could not copy key.";
    }
  });

/* LOAD KEYS */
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

      const type = document.createElement("strong");
      type.textContent = item.key_type + " KEY";

      const details = document.createElement("p");
      details.textContent =
        "ID: " + item.id +
        " | Created: " +
        new Date(item.created_at).toLocaleDateString();

      const expiry = document.createElement("p");
      expiry.textContent = item.expires_at
        ? "Expires: " + new Date(item.expires_at).toLocaleString()
        : "No expiry date";

      const status = document.createElement("p");
      status.textContent = "Status: " + item.status;

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "DELETE";

      deleteButton.addEventListener("click", async () => {
        if (!confirm("Delete this key?")) return;

        try {
          await api("/api/admin/keys/" + encodeURIComponent(item.id), {
            method: "DELETE"
          });

          loadKeys();
        } catch (error) {
          alert(error.message);
        }
      });

      info.append(type, details, expiry, status);
      row.append(info, deleteButton);
      keyList.appendChild(row);
    });

  } catch (error) {
    keyList.textContent = error.message;
  }
}

/* DOWNLOAD */
document.getElementById("downloadButton")
  ?.addEventListener("click", () => {
    document.getElementById("downloadMessage").textContent =
      "Download link is not configured.";
  });

/* CHECK SESSION */
async function checkAccess() {
  try {
    const data = await api("/api/access");

    if (data.admin) {
      showAdminPanel();
      loadKeys();
    } else if (data.access) {
      showDashboard(data.key_type || data.type || "FREE");
    } else {
      showLogin();
    }
  } catch (error) {
    showLogin();
  }
}

checkAccess();
