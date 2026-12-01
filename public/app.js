
const loginPage = document.getElementById("loginPage");
const dashboard = document.getElementById("dashboard");
const adminPanel = document.getElementById("adminPanel");

const loginForm = document.getElementById("loginForm");
const accessKey = document.getElementById("accessKey");
const loginMessage = document.getElementById("loginMessage");

const adminLoginForm = document.getElementById("adminLoginForm");
const adminKey = document.getElementById("adminKey");
const adminMessage = document.getElementById("adminMessage");

const showAdminLogin = document.getElementById("showAdminLogin");
const backToUser = document.getElementById("backToUser");

const logoutButton = document.getElementById("logoutButton");
const adminLogout = document.getElementById("adminLogout");

const createKey = document.getElementById("createKey");
const newKey = document.getElementById("newKey");
const copyKey = document.getElementById("copyKey");
const keyList = document.getElementById("keyList");
const adminActionMessage = document.getElementById("adminActionMessage");

let latestKey = "";

async function api(url, options = {}) {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

function showDashboard() {
  loginPage.hidden = true;
  adminPanel.hidden = true;
  dashboard.hidden = false;
}

function showAdminPanel() {
  loginPage.hidden = true;
  dashboard.hidden = true;
  adminPanel.hidden = false;
  loadKeys();
}

function showLogin() {
  dashboard.hidden = true;
  adminPanel.hidden = true;
  loginPage.hidden = false;
  accessKey.value = "";
  adminKey.value = "";
}

showAdminLogin.addEventListener("click", () => {
  loginForm.hidden = true;
  showAdminLogin.hidden = true;
  adminLoginForm.hidden = false;
});

backToUser.addEventListener("click", () => {
  adminLoginForm.hidden = true;
  loginForm.hidden = false;
  showAdminLogin.hidden = false;
  adminMessage.textContent = "";
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage.textContent = "Checking key...";

  try {
    await api("/api/unlock", {
      method: "POST",
      body: JSON.stringify({ key: accessKey.value })
    });

    loginMessage.textContent = "";
    showDashboard();
  } catch {
    loginMessage.textContent = "Invalid access key!";
  }
});

adminLoginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  adminMessage.textContent = "Checking admin key...";

  try {
    await api("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ key: adminKey.value })
    });

    adminMessage.textContent = "";
    showAdminPanel();
  } catch {
    adminMessage.textContent = "Invalid admin key!";
  }
});

async function logout() {
  try {
    await api("/api/logout", { method: "POST" });
  } finally {
    showLogin();
  }
}

logoutButton.addEventListener("click", logout);
adminLogout.addEventListener("click", logout);

createKey.addEventListener("click", async () => {
  createKey.disabled = true;
  adminActionMessage.textContent = "Creating key...";

  try {
    const data = await api("/api/admin/keys", {
      method: "POST"
    });

    latestKey = data.key;
    newKey.textContent = latestKey;
    copyKey.hidden = false;
    adminActionMessage.textContent = "Key created successfully!";
    await loadKeys();
  } catch {
    adminActionMessage.textContent = "Could not create key.";
  } finally {
    createKey.disabled = false;
  }
});

copyKey.addEventListener("click", async () => {
  if (!latestKey) return;

  try {
    await navigator.clipboard.writeText(latestKey);
    adminActionMessage.textContent = "Key copied!";
  } catch {
    adminActionMessage.textContent = "Copy failed.";
  }
});

async function loadKeys() {
  keyList.textContent = "Loading...";

  try {
    const data = await api("/api/admin/keys");

    if (!data.keys.length) {
      keyList.textContent = "No keys created yet.";
      return;
    }

    keyList.replaceChildren();

    data.keys.forEach((item) => {
      const row = document.createElement("div");
      row.className = "feature-card";

      const label = document.createElement("p");
      label.textContent =
        "Key #" + item.id + " · " +
        new Date(item.created_at).toLocaleString();

      const remove = document.createElement("button");
      remove.textContent = "DELETE";
      remove.type = "button";

      remove.addEventListener("click", async () => {
        if (!confirm("Delete this key?")) return;

        try {
          await api("/api/admin/keys/" + item.id, {
            method: "DELETE"
          });
          await loadKeys();
        } catch {
          adminActionMessage.textContent = "Delete failed.";
        }
      });

      row.append(label, remove);
      keyList.appendChild(row);
    });
  } catch {
    keyList.textContent = "Could not load keys.";
  }
}

document.querySelectorAll(".toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const isOn = button.textContent === "ON";
    button.textContent = isOn ? "OFF" : "ON";
    button.classList.toggle("active", !isOn);
  });
});

async function checkAccess() {
  try {
    const data = await api("/api/access");

    if (data.admin) {
      showAdminPanel();
    } else if (data.unlocked) {
      showDashboard();
    }
  } catch {
    console.error("Could not check access");
  }
}

checkAccess();
