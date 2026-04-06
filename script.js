const firebaseConfig = {
  apiKey: "AIzaSyBheL_181Zx8ANqaX-E0QlAQpr5htCPSfE",
  authDomain: "taskflow-app-47.firebaseapp.com",
  projectId: "taskflow-app-47",
  storageBucket: "taskflow-app-47.firebasestorage.app",
  messagingSenderId: "747599639696",
  appId: "1:747599639696:web:45f3ac46ee13375dc5d415"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

class TaskFlow {
  constructor() {
    this.tasks = [];
    this.currentFilter = 'all';
    this.searchQuery = '';
    this.history = [];
    this.historyIndex = -1;
    this.draggedItem = null;
    this.currentUser = null;
    this.syncInProgress = false;
    this.initElements();
    this.bindEvents();
    this.setupAuth();
  }

  initElements() {
    this.taskTitle = document.getElementById('taskTitle');
    this.taskDesc = document.getElementById('taskDesc');
    this.taskDue = document.getElementById('taskDue');
    this.taskPriority = document.getElementById('taskPriority');
    this.addBtn = document.getElementById('addTaskBtn');
    this.tasksContainer = document.getElementById('tasksContainer');
    this.totalCount = document.getElementById('totalCount');
    this.activeCount = document.getElementById('activeCount');
    this.completedCount = document.getElementById('completedCount');
    this.searchInput = document.getElementById('searchInput');
    this.filterBtns = document.querySelectorAll('.filter-btn');
    this.themeToggle = document.getElementById('themeToggle');
    this.undoBtn = document.getElementById('undoBtn');
    this.redoBtn = document.getElementById('redoBtn');
    this.exportBtn = document.getElementById('exportBtn');
    this.importBtn = document.getElementById('importBtn');
    this.importFile = document.getElementById('importFile');
    this.loginBtn = document.getElementById('loginBtn');
    this.logoutBtn = document.getElementById('logoutBtn');
    this.userInfo = document.getElementById('userInfo');
    this.syncStatus = document.getElementById('syncStatus');
  }

  bindEvents() {
    this.addBtn.addEventListener('click', () => this.addTask());
    this.searchInput.addEventListener('input', (e) => {
      this.searchQuery = e.target.value.toLowerCase();
      this.render();
    });
    
    this.filterBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        this.filterBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.currentFilter = btn.dataset.filter;
        this.render();
      });
    });

    this.themeToggle.addEventListener('click', () => {
      document.body.classList.toggle('dark');
      this.themeToggle.textContent = document.body.classList.contains('dark') ? 'Light' : 'Dark';
    });

    if (this.undoBtn) this.undoBtn.addEventListener('click', () => this.undo());
    if (this.redoBtn) this.redoBtn.addEventListener('click', () => this.redo());
    if (this.exportBtn) this.exportBtn.addEventListener('click', () => this.exportData());
    if (this.importBtn) this.importBtn.addEventListener('click', () => this.importFile.click());
    if (this.importFile) this.importFile.addEventListener('change', (e) => this.importData(e));
    if (this.loginBtn) this.loginBtn.addEventListener('click', () => this.signIn());
    if (this.logoutBtn) this.logoutBtn.addEventListener('click', () => this.signOut());
  }

  setupAuth() {
    auth.onAuthStateChanged(async (user) => {
      if (user) {
        this.currentUser = user;
        this.loginBtn.style.display = 'none';
        this.logoutBtn.style.display = 'inline-block';
        this.userInfo.innerHTML = `<img src="${user.photoURL || ''}" class="user-avatar"> <span>${user.displayName || user.email}</span>`;
        this.updateSyncStatus('synced', 'Connected to cloud');
        await this.loadFromFirestore();
      } else {
        this.currentUser = null;
        this.loginBtn.style.display = 'inline-block';
        this.logoutBtn.style.display = 'none';
        this.userInfo.innerHTML = '';
        this.tasks = [];
        this.loadFromStorage();
        this.updateSyncStatus('offline', 'Offline - Sign in to sync across devices');
        this.render();
      }
    });
  }

  async signIn() {
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(provider);
    } catch (error) {
      console.error('Sign in failed:', error);
      alert('Sign in failed: ' + error.message);
    }
  }

  async signOut() {
    try {
      await auth.signOut();
    } catch (error) {
      console.error('Sign out failed:', error);
    }
  }

  updateSyncStatus(status, message) {
    this.syncStatus.textContent = message;
    this.syncStatus.className = 'sync-status';
    if (status === 'synced') this.syncStatus.classList.add('synced');
    if (status === 'syncing') this.syncStatus.classList.add('syncing');
  }

  showLoading(show) {
    let overlay = document.querySelector('.loading-overlay');
    if (show) {
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.className = 'loading-overlay';
        overlay.innerHTML = `
          <div class="loading-spinner">
            <div class="spinner"></div>
            <p>Syncing with cloud...</p>
          </div>
        `;
        document.body.appendChild(overlay);
      }
    } else {
      if (overlay) overlay.remove();
    }
  }

  async loadFromFirestore() {
    if (!this.currentUser) return;
    
    this.showLoading(true);
    this.updateSyncStatus('syncing', 'Syncing with cloud...');
    
    try {
      const userDocRef = db.collection('users').doc(this.currentUser.uid);
      const userDoc = await userDocRef.get();
      
      if (userDoc.exists) {
        const data = userDoc.data();
        if (data.tasks && Array.isArray(data.tasks)) {
          this.tasks = data.tasks;
          this.saveToStorage();
        }
      }
      
      const unsubscribe = db.collection('users').doc(this.currentUser.uid)
        .onSnapshot((doc) => {
          if (!this.syncInProgress && doc.exists) {
            const data = doc.data();
            if (data.tasks && Array.isArray(data.tasks)) {
              this.tasks = data.tasks;
              this.saveToStorage();
              this.render();
              this.updateSyncStatus('synced', 'Synced with cloud');
            }
          }
        });
      
      this.unsubscribe = unsubscribe;
      
    } catch (error) {
      console.error('Firestore error:', error);
      this.updateSyncStatus('offline', 'Sync failed - working offline');
    } finally {
      this.showLoading(false);
      this.render();
    }
  }

  async saveToFirestore() {
    if (!this.currentUser || this.syncInProgress) return;
    
    this.syncInProgress = true;
    this.updateSyncStatus('syncing', 'Saving to cloud...');
    
    try {
      const userDocRef = db.collection('users').doc(this.currentUser.uid);
      await userDocRef.set({
        tasks: this.tasks,
        lastUpdated: firebase.firestore.FieldValue.serverTimestamp(),
        email: this.currentUser.email
      });
      this.updateSyncStatus('synced', 'Saved to cloud');
    } catch (error) {
      console.error('Save to Firestore failed:', error);
      this.updateSyncStatus('offline', 'Save failed - check connection');
    } finally {
      this.syncInProgress = false;
    }
  }

  saveToStorage() {
    localStorage.setItem('taskflow_tasks', JSON.stringify(this.tasks));
  }

  loadFromStorage() {
    const saved = localStorage.getItem('taskflow_tasks');
    if (saved) {
      this.tasks = JSON.parse(saved);
    }
  }

  saveToHistory() {
    if (this.historyIndex < this.history.length - 1) {
      this.history = this.history.slice(0, this.historyIndex + 1);
    }
    this.history.push(JSON.parse(JSON.stringify(this.tasks)));
    this.historyIndex = this.history.length - 1;
    if (this.history.length > 50) {
      this.history.shift();
      this.historyIndex--;
    }
    this.updateUndoRedoButtons();
  }

  undo() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      this.tasks = JSON.parse(JSON.stringify(this.history[this.historyIndex]));
      this.saveToStorage();
      this.saveToFirestore();
      this.render();
      this.updateUndoRedoButtons();
    }
  }

  redo() {
    if (this.historyIndex < this.history.length - 1) {
      this.historyIndex++;
      this.tasks = JSON.parse(JSON.stringify(this.history[this.historyIndex]));
      this.saveToStorage();
      this.saveToFirestore();
      this.render();
      this.updateUndoRedoButtons();
    }
  }

  updateUndoRedoButtons() {
    if (this.undoBtn) {
      this.undoBtn.disabled = this.historyIndex <= 0;
      this.redoBtn.disabled = this.historyIndex >= this.history.length - 1;
    }
  }

  async addTask() {
    const title = this.taskTitle.value.trim();
    if (!title) {
      alert('Please enter a task title');
      return;
    }

    const task = {
      id: Date.now(),
      title: title,
      description: this.taskDesc.value.trim(),
      dueDate: this.taskDue.value,
      priority: this.taskPriority.value,
      completed: false,
      createdAt: new Date().toISOString(),
      order: this.tasks.length
    };

    this.tasks.unshift(task);
    this.reorderTasks();
    this.saveToStorage();
    await this.saveToFirestore();
    this.saveToHistory();
    this.clearForm();
    this.render();
  }

  reorderTasks() {
    this.tasks.forEach((task, index) => {
      task.order = index;
    });
  }

  clearForm() {
    this.taskTitle.value = '';
    this.taskDesc.value = '';
    this.taskDue.value = '';
    this.taskPriority.value = 'medium';
    this.taskTitle.focus();
  }

  async toggleComplete(id) {
    const task = this.tasks.find(t => t.id === id);
    if (task) {
      task.completed = !task.completed;
      this.saveToStorage();
      await this.saveToFirestore();
      this.saveToHistory();
      this.render();
    }
  }

  async deleteTask(id) {
    if (confirm('Delete this task?')) {
      this.tasks = this.tasks.filter(t => t.id !== id);
      this.reorderTasks();
      this.saveToStorage();
      await this.saveToFirestore();
      this.saveToHistory();
      this.render();
    }
  }

  async editTask(id) {
    const task = this.tasks.find(t => t.id === id);
    if (!task) return;

    const newTitle = prompt('Edit title:', task.title);
    if (newTitle !== null && newTitle.trim()) {
      task.title = newTitle.trim();
    }

    const newDesc = prompt('Edit description:', task.description);
    if (newDesc !== null) {
      task.description = newDesc.trim();
    }

    this.saveToStorage();
    await this.saveToFirestore();
    this.saveToHistory();
    this.render();
  }

  exportData() {
    const data = {
      tasks: this.tasks,
      exportDate: new Date().toISOString(),
      version: '1.0'
    };
    
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `taskflow-backup-${new Date().toISOString().slice(0, 19)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async importData(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = JSON.parse(e.target.result);
        if (data.tasks && Array.isArray(data.tasks)) {
          this.tasks = data.tasks;
          this.reorderTasks();
          this.saveToStorage();
          await this.saveToFirestore();
          this.saveToHistory();
          this.render();
          alert(`Imported ${this.tasks.length} tasks successfully!`);
        } else {
          alert('Invalid file format');
        }
      } catch (error) {
        alert('Error parsing file');
      }
    };
    reader.readAsText(file);
    this.importFile.value = '';
  }

  handleDragStart(e, index) {
    this.draggedItem = index;
    e.dataTransfer.effectAllowed = 'move';
    e.target.classList.add('dragging');
  }

  handleDragOver(e, index) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    
    if (this.draggedItem === null || this.draggedItem === index) return;
    
    const tasks = this.getFilteredTasks();
    const draggedTask = tasks[this.draggedItem];
    const targetTask = tasks[index];
    
    if (draggedTask && targetTask) {
      const realDraggedIndex = this.tasks.findIndex(t => t.id === draggedTask.id);
      const realTargetIndex = this.tasks.findIndex(t => t.id === targetTask.id);
      
      if (realDraggedIndex !== -1 && realTargetIndex !== -1) {
        const temp = this.tasks[realDraggedIndex];
        this.tasks[realDraggedIndex] = this.tasks[realTargetIndex];
        this.tasks[realTargetIndex] = temp;
        this.reorderTasks();
        this.draggedItem = index;
        this.render();
      }
    }
  }

  async handleDragEnd(e) {
    e.target.classList.remove('dragging');
    this.draggedItem = null;
    this.saveToStorage();
    await this.saveToFirestore();
    this.saveToHistory();
  }

  getFilteredTasks() {
    let filtered = [...this.tasks];

    if (this.currentFilter === 'active') {
      filtered = filtered.filter(t => !t.completed);
    } else if (this.currentFilter === 'completed') {
      filtered = filtered.filter(t => t.completed);
    }

    if (this.searchQuery) {
      filtered = filtered.filter(t => 
        t.title.toLowerCase().includes(this.searchQuery) ||
        t.description.toLowerCase().includes(this.searchQuery)
      );
    }

    return filtered;
  }

  updateStats() {
    const total = this.tasks.length;
    const active = this.tasks.filter(t => !t.completed).length;
    const completed = this.tasks.filter(t => t.completed).length;
    
    this.totalCount.textContent = total;
    this.activeCount.textContent = active;
    this.completedCount.textContent = completed;
  }

  formatDate(dateString) {
    if (!dateString) return 'No due date';
    const date = new Date(dateString);
    return date.toLocaleDateString();
  }

  getPriorityClass(priority) {
    switch(priority) {
      case 'high': return 'priority-high';
      case 'medium': return 'priority-medium';
      case 'low': return 'priority-low';
      default: return 'priority-medium';
    }
  }

  render() {
    const filtered = this.getFilteredTasks();
    this.updateStats();

    if (filtered.length === 0) {
      this.tasksContainer.innerHTML = `
        <div class="empty-state">
          <p>No tasks found. Add your first task above!</p>
        </div>
      `;
      return;
    }

    this.tasksContainer.innerHTML = filtered.map((task, idx) => `
      <div class="task-card ${task.completed ? 'completed' : ''}" data-id="${task.id}" draggable="true" data-index="${idx}">
        <div class="task-content">
          <div class="task-title">${this.escapeHtml(task.title)}</div>
          ${task.description ? `<div class="task-desc">${this.escapeHtml(task.description)}</div>` : ''}
          <div class="task-meta">
            <span>Due: ${this.formatDate(task.dueDate)}</span>
            <span class="task-priority ${this.getPriorityClass(task.priority)}">
              ${task.priority.toUpperCase()}
            </span>
          </div>
        </div>
        <div class="task-actions">
          <button class="complete-btn" data-action="complete" title="Complete">✓</button>
          <button class="edit-btn" data-action="edit" title="Edit">✎</button>
          <button class="delete-btn" data-action="delete" title="Delete">✗</button>
        </div>
      </div>
    `).join('');

    this.tasksContainer.querySelectorAll('.task-card').forEach(card => {
      const id = parseInt(card.dataset.id);
      const index = parseInt(card.dataset.index);
      
      card.addEventListener('dragstart', (e) => this.handleDragStart(e, index));
      card.addEventListener('dragover', (e) => this.handleDragOver(e, index));
      card.addEventListener('dragend', (e) => this.handleDragEnd(e));
      
      card.querySelector('[data-action="complete"]').addEventListener('click', () => this.toggleComplete(id));
      card.querySelector('[data-action="edit"]').addEventListener('click', () => this.editTask(id));
      card.querySelector('[data-action="delete"]').addEventListener('click', () => this.deleteTask(id));
    });
  }

  escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new TaskFlow();
});