
const loginPage = document.getElementById("loginPage");
const dashboard = document.getElementById("dashboard");
const loginForm = document.getElementById("loginForm");
const accessKey = document.getElementById("accessKey");
const loginMessage = document.getElementById("loginMessage");
const logoutButton = document.getElementById("logoutButton");

async function checkAccess() {
  try {
    const response = await fetch("/api/access");
    const data = await response.json();

    if (data.unlocked) {
      showDashboard();
    }
  } catch {
    console.error("Could not check access");
  }
}

function showDashboard() {
  loginPage.hidden = true;
  dashboard.hidden = false;
}

function showLogin() {
  dashboard.hidden = true;
  loginPage.hidden = false;
  accessKey.value = "";
}

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  loginMessage.textContent = "Checking key...";

  try {
    const response = await fetch("/api/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: accessKey.value })
    });

    const data = await response.json();

    if (response.ok && data.success) {
      loginMessage.textContent = "";
      showDashboard();
    } else {
      loginMessage.textContent = "Invalid access key!";
    }
  } catch {
    loginMessage.textContent = "Connection error. Try again.";
  }
});

logoutButton.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST" });
  showLogin();
});

document.querySelectorAll(".toggle").forEach((button) => {
  button.addEventListener("click", () => {
    const isOn = button.textContent === "ON";
    button.textContent = isOn ? "OFF" : "ON";
    button.classList.toggle("active", !isOn);
  });
});

checkAccess();
