(() => {
  const errorEl = document.getElementById("auth-error");
  const form = document.getElementById("email-auth-form");
  const submit = document.getElementById("email-auth-submit");
  const toggle = document.getElementById("auth-mode-toggle");
  const description = document.getElementById("auth-description");
  const googleButton = document.getElementById("google-auth-button");
  const logoutButton = document.getElementById("logout-button");
  const accountLabel = document.getElementById("account-label");

  let isSignUp = false;
  let currentUserId = null;
  let saveTimer = null;
  let client = null;

  function message(text) { errorEl.textContent = text || ""; }

  function getClient() {
    if (client) return client;
    const url = window.GRADE_TRACKER_SUPABASE_URL;
    const key = window.GRADE_TRACKER_SUPABASE_ANON_KEY;
    if (!url || !key || url.includes("YOUR_") || key.includes("YOUR_")) {
      throw new Error("Add your Supabase Project URL and publishable/anon key in supabase.js first.");
    }
    if (!window.supabase || !window.supabase.createClient) {
      throw new Error("Supabase could not load. Check your internet connection and refresh.");
    }
    client = window.supabase.createClient(url, key);
    window.gradeTrackerSupabase = client;
    return client;
  }

  function setMode(signUp) {
    isSignUp = signUp;
    submit.textContent = signUp ? "Create account" : "Sign in with email";
    description.textContent = signUp
      ? "Create an account to save your grades across devices."
      : "Sign in to access your grades from any device.";
    document.getElementById("auth-password").autocomplete = signUp ? "new-password" : "current-password";
    toggle.textContent = signUp ? "Already have an account? Sign in" : "Need an account? Sign up";
    message("");
  }

  toggle.addEventListener("click", () => setMode(!isSignUp));

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    message("");
    submit.disabled = true;
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;
    try {
      const sb = getClient();
      const result = isSignUp
        ? await sb.auth.signUp({ email, password })
        : await sb.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      if (isSignUp && !result.data.session) {
        message("Account created. Check your email to confirm it, then sign in.");
      }
    } catch (error) {
      message(error.message || "Authentication failed. Please try again.");
    } finally {
      submit.disabled = false;
    }
  });

  googleButton.addEventListener("click", async () => {
    message("");
    googleButton.disabled = true;
    try {
      const sb = getClient();
      const { error } = await sb.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: window.location.origin }
      });
      if (error) throw error;
    } catch (error) {
      message(error.message || "Google sign-in could not start.");
      googleButton.disabled = false;
    }
  });

  logoutButton.addEventListener("click", async () => {
    try {
      const { error } = await getClient().auth.signOut();
      if (error) throw error;
      currentUserId = null;
      document.body.classList.remove("authenticated");
    } catch (error) { message(error.message); }
  });

  async function loadUserData(userId) {
    const sb = getClient();
    const { data, error } = await sb.from("grade_tracker_data")
      .select("data").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    if (window.setGradeTrackerData) {
      if (data && data.data) {
        // An existing account's cloud data takes precedence.
        window.setGradeTrackerData(data.data);
      } else {
        // First sign-in on the original no-login tracker: preserve and migrate
        // the browser-local subjects, tests and topic progress into this account.
        const localData = window.getGradeTrackerData
          ? window.getGradeTrackerData()
          : { subjects: [], tests: [], topicMeta: {} };
        window.setGradeTrackerData(localData);
      }
    }
    currentUserId = userId;
    // Create the cloud record from the preserved local data on first sign-in.
    if (!data || !data.data) window.syncGradeTrackerData();
    accountLabel.textContent = "";
    document.body.classList.add("authenticated");
  }

  window.syncGradeTrackerData = function () {
    if (!currentUserId) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        const data = window.getGradeTrackerData();
        const { error } = await getClient().from("grade_tracker_data").upsert({
          user_id: currentUserId,
          data,
          updated_at: new Date().toISOString()
        }, { onConflict: "user_id" });
        if (error) console.error("Could not sync Grade Tracker data:", error.message);
      } catch (error) {
        console.error("Could not sync Grade Tracker data:", error.message);
      }
    }, 500);
  };

  async function start() {
    try {
      const sb = getClient();
      const { data: { session }, error } = await sb.auth.getSession();
      if (error) throw error;
      if (session) await loadUserData(session.user.id);
      sb.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" || !session) {
          currentUserId = null;
          document.body.classList.remove("authenticated");
          return;
        }
        if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "INITIAL_SESSION") {
          // Defer Supabase calls until after the auth callback completes.
          setTimeout(() => loadUserData(session.user.id).catch(err => {
            message("Could not load your saved grades: " + err.message);
          }), 0);
        }
      });
    } catch (error) {
      message(error.message || "Could not initialise sign-in.");
    }
  }

  setMode(false);
  start();
})();
