import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, query, where, orderBy, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.0.1/firebase-firestore.js";

// นำค่าจาก Firebase Project Settings มาวางตรงนี้
const firebaseConfig = {
  apiKey: "YOUR_API_KEY",
  authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
  projectId: "YOUR_PROJECT_ID",
  storageBucket: "YOUR_PROJECT_ID.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId: "YOUR_APP_ID"
};

const app = initializeApp(firebaseConfig);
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

// ลงทะเบียน Service Worker สำหรับ PWA
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js");
}

// Auth Actions
const handleLogin = () => signInWithPopup(auth, provider).catch(err => alert(err.message));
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
    if (unsubscribeNotes) unsubscribeNotes();
  }
});

// ดึงรายการโน้ตแบบ Real-time
function listenToNotes() {
  const q = query(
    collection(db, "notes"),
    where("uid", "==", currentUser.uid),
    orderBy("updatedAt", "desc")
  );

  unsubscribeNotes = onSnapshot(q, (snapshot) => {
    notesContainer.innerHTML = "";
    snapshot.forEach((docSnap) => {
      const data = docSnap.data();
      const div = document.createElement("div");
      div.className = `p-2 rounded note-item ${docSnap.id === currentNoteId ? "active" : ""}`;
      div.innerHTML = `
        <div class="fw-semibold text-truncate">${data.title || "ไม่มีชื่อเรื่อง"}</div>
        <div class="small text-muted text-truncate">${data.content || "ว่างเปล่า"}</div>
      `;
      div.onclick = () => selectNote(docSnap.id, data);
      notesContainer.appendChild(div);

      // อัปเดตเนื้อหาในหน้าจออัตโนมัติถ้าอีกเครื่องกำลังพิมพ์โน้ตเดียวกันอยู่ (และเราไม่ได้โฟกัสพิมพ์อยู่)
      if (docSnap.id === currentNoteId && document.activeElement !== noteContent && document.activeElement !== noteTitle) {
        noteTitle.value = data.title || "";
        noteContent.value = data.content || "";
      }
    });
  });
}

// เลือกเปิดโน้ต
function selectNote(id, data) {
  currentNoteId = id;
  noteTitle.disabled = false;
  noteContent.disabled = false;
  deleteNoteBtn.classList.remove("d-none");

  noteTitle.value = data.title || "";
  noteContent.value = data.content || "";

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
  const docRef = await addDoc(collection(db, "notes"), {
    uid: currentUser.uid,
    title: "โน้ตใหม่",
    content: "",
    updatedAt: serverTimestamp()
  });
  selectNote(docRef.id, { title: "โน้ตใหม่", content: "" });
  noteTitle.focus();
};

// ระบบ Auto-Save (รอหยุดพิมพ์ 1 วินาทีแล้วบันทึก)
function triggerAutoSave() {
  if (!currentNoteId) return;
  saveStatus.textContent = "กำลังบันทึก...";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    await updateDoc(doc(db, "notes", currentNoteId), {
      title: noteTitle.value,
      content: noteContent.value,
      updatedAt: serverTimestamp()
    });
    saveStatus.textContent = "บันทึกแล้ว ✓";
  }, 1000);
}

noteTitle.addEventListener("input", triggerAutoSave);
noteContent.addEventListener("input", triggerAutoSave);

// ลบโน้ต
deleteNoteBtn.onclick = async () => {
  if (!currentNoteId || !confirm("ต้องการลบโน้ตนี้ใช่หรือไม่?")) return;
  await deleteDoc(doc(db, "notes", currentNoteId));
  currentNoteId = null;
  noteTitle.value = "";
  noteContent.value = "";
  noteTitle.disabled = true;
  noteContent.disabled = true;
  deleteNoteBtn.classList.add("d-none");
  backBtn.click();
};