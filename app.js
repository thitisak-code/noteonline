import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAnalytics, isSupported as isAnalyticsSupported } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, query, where, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { firebaseConfig } from "./config.js?v=3";

const app = initializeApp(firebaseConfig);
isAnalyticsSupported().then((supported) => {
  if (supported) getAnalytics(app);
}).catch(() => {});
const auth = getAuth(app);
const db = getFirestore(app);
const provider = new GoogleAuthProvider();

let currentUser = null;
let currentNoteId = null;
let unsubscribeNotes = null;
let saveTimer = null;

// Elements
const loginScreen = document.getElementById("loginScreen");
const mainApp = document.getElementById("mainApp");
const loginBtn = document.getElementById("loginBtn");
const loginBtnCenter = document.getElementById("loginBtnCenter");
const logoutBtn = document.getElementById("logoutBtn");
const notesContainer = document.getElementById("notesContainer");
const newNoteBtn = document.getElementById("newNoteBtn");
const deleteNoteBtn = document.getElementById("deleteNoteBtn");
const noteTitle = document.getElementById("noteTitle");
const noteContent = document.getElementById("noteContent");
const saveStatus = document.getElementById("saveStatus");
const sidebarCol = document.getElementById("sidebarCol");
const editorCol = document.getElementById("editorCol");
const backBtn = document.getElementById("backBtn");
const authError = document.getElementById("authError");

function showAuthError(msg) {
  if (authError) {
    authError.textContent = msg;
    authError.classList.remove("d-none");
  } else {
    alert(msg);
  }
}

function clearAuthError() {
  if (authError) {
    authError.textContent = "";
    authError.classList.add("d-none");
  }
}

// ลงทะเบียน Service Worker สำหรับ PWA
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// Auth Actions
const handleLogin = async () => {
  clearAuthError();
  loginBtn.disabled = true;
  loginBtnCenter.disabled = true;
  const originalText = loginBtnCenter.textContent;
  loginBtnCenter.textContent = "กำลังเข้าสู่ระบบ...";

  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    console.error("Login error:", err);
    let hint = "";
    if (err?.code === "auth/unauthorized-domain") {
      hint = ` (กรุณาเพิ่ม "${window.location.hostname}" ใน Firebase Console -> Authentication -> Settings -> Authorized domains)`;
    } else if (err?.code === "auth/operation-not-allowed") {
      hint = " (กรุณาเปิดใช้งาน Google Sign-in ใน Firebase Console -> Authentication -> Sign-in method)";
    } else if (err?.code === "auth/popup-blocked") {
      hint = " (เบราว์เซอร์บล็อกหน้าต่าง Popup กรุณาอนุญาต Popup สำหรับเว็บนี้)";
    }
    showAuthError(`เข้าสู่ระบบไม่สำเร็จ: ${err?.message || err}${hint}`);
  } finally {
    loginBtn.disabled = false;
    loginBtnCenter.disabled = false;
    loginBtnCenter.textContent = originalText;
  }
};
loginBtn.onclick = handleLogin;
loginBtnCenter.onclick = handleLogin;
logoutBtn.onclick = () => signOut(auth);

onAuthStateChanged(auth, (user) => {
  currentUser = user;
  if (user) {
    loginScreen.classList.add("d-none");
    mainApp.classList.remove("d-none");
    loginBtn.classList.add("d-none");
    logoutBtn.classList.remove("d-none");
    listenToNotes();
  } else {
    loginScreen.classList.remove("d-none");
    mainApp.classList.add("d-none");
    loginBtn.classList.remove("d-none");
    logoutBtn.classList.add("d-none");
    if (unsubscribeNotes) {
      unsubscribeNotes();
      unsubscribeNotes = null;
    }
    currentNoteId = null;
    notesContainer.innerHTML = "";
    noteTitle.value = "";
    noteContent.value = "";
    noteTitle.disabled = true;
    noteContent.disabled = true;
    deleteNoteBtn.classList.add("d-none");
    saveStatus.textContent = "";
  }
});

// ดึงรายการโน้ตแบบ Real-time
function listenToNotes() {
  if (unsubscribeNotes) {
    unsubscribeNotes();
  }

  const q = query(
    collection(db, "notes"),
    where("uid", "==", currentUser.uid)
  );

  unsubscribeNotes = onSnapshot(
    q,
    (snapshot) => {
      const notes = snapshot.docs.map((docSnap) => ({
        id: docSnap.id,
        data: docSnap.data(),
        pending: docSnap.metadata.hasPendingWrites
      }));

      notes.sort((a, b) => {
        const timeA = a.data.updatedAt?.toMillis?.() ?? (a.pending ? Date.now() : 0);
        const timeB = b.data.updatedAt?.toMillis?.() ?? (b.pending ? Date.now() : 0);
        return timeB - timeA;
      });

      notesContainer.innerHTML = "";
      notes.forEach(({ id, data }) => {
        const div = document.createElement("div");
        div.className = `p-2 rounded note-item ${id === currentNoteId ? "active" : ""}`;
        div.dataset.noteId = id;

        const titleDiv = document.createElement("div");
        titleDiv.className = "fw-semibold text-truncate";
        titleDiv.textContent = data.title || "ไม่มีชื่อเรื่อง";

        const contentDiv = document.createElement("div");
        contentDiv.className = "small text-muted text-truncate";
        contentDiv.textContent = data.content || "ว่างเปล่า";

        div.append(titleDiv, contentDiv);
        div.onclick = () => selectNote(id, data);
        notesContainer.appendChild(div);

        // อัปเดตเนื้อหาในหน้าจออัตโนมัติถ้าอีกเครื่องกำลังพิมพ์โน้ตเดียวกันอยู่ (และเราไม่ได้โฟกัสพิมพ์อยู่)
        if (id === currentNoteId && document.activeElement !== noteContent && document.activeElement !== noteTitle) {
          noteTitle.value = data.title || "";
          noteContent.value = data.content || "";
        }
      });
    },
    (err) => {
      console.error("Firestore listen error:", err);
      saveStatus.textContent = "โหลดโน้ตไม่สำเร็จ";
    }
  );
}

// เลือกเปิดโน้ต
function selectNote(id, data) {
  currentNoteId = id;
  noteTitle.disabled = false;
  noteContent.disabled = false;
  deleteNoteBtn.classList.remove("d-none");

  noteTitle.value = data.title || "";
  noteContent.value = data.content || "";

  notesContainer.querySelectorAll(".note-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.noteId === id);
  });

  // สลับหน้าจอบนมือถือ
  sidebarCol.classList.add("mobile-hidden");
  editorCol.classList.remove("mobile-hidden");
}

// ปุ่มกลับหน้ารายการบน Android
backBtn.onclick = () => {
  sidebarCol.classList.remove("mobile-hidden");
  editorCol.classList.add("mobile-hidden");
};

// สร้างโน้ตใหม่
newNoteBtn.onclick = async () => {
  if (!currentUser) return;
  try {
    const docRef = await addDoc(collection(db, "notes"), {
      uid: currentUser.uid,
      title: "โน้ตใหม่",
      content: "",
      updatedAt: serverTimestamp()
    });
    selectNote(docRef.id, { title: "โน้ตใหม่", content: "" });
    noteTitle.focus();
  } catch (err) {
    alert("สร้างโน้ตไม่สำเร็จ: " + err.message);
  }
};

// ระบบ Auto-Save (รอหยุดพิมพ์ 1 วินาทีแล้วบันทึก)
function triggerAutoSave() {
  if (!currentNoteId) return;
  saveStatus.textContent = "กำลังบันทึก...";
  clearTimeout(saveTimer);
  const noteIdToSave = currentNoteId;
  const titleToSave = noteTitle.value;
  const contentToSave = noteContent.value;
  saveTimer = setTimeout(async () => {
    try {
      await updateDoc(doc(db, "notes", noteIdToSave), {
        title: titleToSave,
        content: contentToSave,
        updatedAt: serverTimestamp()
      });
      saveStatus.textContent = "บันทึกแล้ว ✓";
    } catch (err) {
      console.error("Auto-save error:", err);
      saveStatus.textContent = "บันทึกไม่สำเร็จ";
    }
  }, 1000);
}

noteTitle.addEventListener("input", triggerAutoSave);
noteContent.addEventListener("input", triggerAutoSave);

// ลบโน้ต
deleteNoteBtn.onclick = async () => {
  if (!currentNoteId || !confirm("ต้องการลบโน้ตนี้ใช่หรือไม่?")) return;
  clearTimeout(saveTimer);
  try {
    await deleteDoc(doc(db, "notes", currentNoteId));
    currentNoteId = null;
    noteTitle.value = "";
    noteContent.value = "";
    noteTitle.disabled = true;
    noteContent.disabled = true;
    deleteNoteBtn.classList.add("d-none");
    backBtn.click();
  } catch (err) {
    alert("ลบโน้ตไม่สำเร็จ: " + err.message);
  }
};