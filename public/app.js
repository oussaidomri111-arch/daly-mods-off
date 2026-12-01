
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
    throw new Error(data.message || data.error || "Something went wrong");
  }

  return data;
}

function show(id) {
  document.getElementById(id).hidden = false;
}

function hide(id) {
  document.getElementById(id).hidden = true;
}

function showLogin() {
  show("loginPage");
  hide("dashboard");
  hide("adminPanel");
}

function showDashboard() {
  hide("loginPage");
  show("dashboard");
  hide("adminPanel");
}

function showAdminPanel() {
  hide("loginPage");
  hide("dashboard");
  show("adminPanel");
}

/* USER LOGIN */
document.getElementById("loginForm")
  .addEventListener("submit", async (event) => {
    event.preventDefault();

    const message = document.getElementById("loginMessage");
    const key = document.getElementById("accessKey").value.trim();

    message.textContent = "Checking key...";

    try {
      await api("/api/unlock", {
        method: "POST",
        body: JSON.stringify({ key })
      });

      message.textContent = "";
      showDashboard();
    } catch (error) {
      message.textContent = error.message;
    }
  });

/* SHOW ADMIN LOGIN */
document.getElementById("showAdminLogin")
  .addEventListener("click", () => {
    hide("loginForm");
    show("adminLoginForm");
    hide("showAdminLogin");
  });

/* BACK */
document.getElementById("backToUser")
  .addEventListener("click", () => {
    show("loginForm");
    hide("adminLoginForm");
    show("showAdminLogin");
  });

/* ADMIN LOGIN */
document.getElementById("adminLoginForm")
  .addEventListener("submit", async (event) => {
    event.preventDefault();

    const message = document.getElementById("adminMessage");
    const key = document.getElementById("adminKey").value.trim();

    message.textContent = "Checking admin key...";

    try {
      await api("/api/admin/login", {
        method: "POST",
        body: JSON.stringify({ key })
      });

      message.textContent = "";
      showAdminPanel();
      loadKeys();
    } catch (error) {
      message.textContent = error.message;
    }
  });

/* USER LOGOUT */
document.getElementById("logoutButton")
  .addEventListener("click", async () => {
    try {
      await api("/api/logout", { method: "POST" });
    } catch (error) {
      console.error(error);
    }

    showLogin();
  });

/* ADMIN LOGOUT */
document.getElementById("adminLogout")
  .addEventListener("click", async () => {
    try {
      await api("/api/logout", { method: "POST" });
    } catch (error) {
      console.error(error);
    }

    showLogin();
  });

/* CREATE KEY */
document.getElementById("createKey")
  .addEventListener("click", async () => {
    const message = document.getElementById("adminActionMessage");
    const newKey = document.getElementById("newKey");

    message.textContent = "Creating key...";
    newKey.textContent = "";
    hide("copyKey");

    try {
      const data = await api("/api/admin/keys", {
        method: "POST",
        body: JSON.stringify({})
      });

      const key = data.key || data.accessKey;

      if (!key) {
        throw new Error("The server did not return a key.");
      }

      newKey.textContent = key;
      show("copyKey");
      message.textContent = "Key created successfully.";

      loadKeys();
    } catch (error) {
      message.textContent = error.message;
    }
  });

/* COPY KEY */
document.getElementById("copyKey")
  .addEventListener("click", async () => {
    const key = document.getElementById("newKey").textContent;
    const message = document.getElementById("adminActionMessage");

    try {
      await navigator.clipboard.writeText(key);
      message.textContent = "Key copied!";
    } catch (error) {
      message.textContent = "Could not copy the key.";
    }
  });

/* LOAD KEYS */
async function loadKeys() {
  const keyList = document.getElementById("keyList");
  keyList.textContent = "Loading keys...";

  try {
    const data = await api("/api/admin/keys");
    const keys = Array.isArray(data) ? data : data.keys;

    keyList.replaceChildren();

    if (!Array.isArray(keys) || keys.length === 0) {
      keyList.textContent = "No keys found.";
      return;
    }

    keys.forEach((item) => {
      const row = document.createElement("div");
      row.className = "key-row";

      const info = document.createElement("span");
      info.textContent =
        "Key ID: " + item.id +
        " | Created: " + (item.created_at || "Unknown");

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "DELETE";

      deleteButton.addEventListener("click", async () => {
        if (!confirm("Delete this access key?")) return;

        try {
          await api("/api/admin/keys/" + encodeURIComponent(item.id), {
            method: "DELETE"
          });

          loadKeys();
        } catch (error) {
          alert(error.message);
        }
      });

      row.append(info, deleteButton);
      keyList.appendChild(row);
    });
  } catch (error) {
    keyList.textContent = error.message;
  }
}

/* DOWNLOAD BUTTON */
const downloadButton = document.getElementById("downloadButton");

if (downloadButton) {
  downloadButton.addEventListener("click", () => {
    const downloadMessage =
      document.getElementById("downloadMessage");

    const downloadUrl = "PUT_SAFE_FILE_URL_HERE";

    if (downloadUrl === "PUT_SAFE_FILE_URL_HERE") {
      downloadMessage.textContent =
        "Download link is not configured yet.";
      return;
    }

    window.open(downloadUrl, "_blank", "noopener,noreferrer");
  });
}

/* CHECK SESSION */
async function checkAccess() {
  try {
    const data = await api("/api/access");

    if (data.admin) {
      showAdminPanel();
      loadKeys();
    } else if (data.access) {
      showDashboard();
    } else {
      showLogin();
    }
  } catch (error) {
    showLogin();
  }
}

checkAccess();
