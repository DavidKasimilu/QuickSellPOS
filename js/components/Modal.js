export const Modal = {
  container: null,

  init() {
    this.container = document.getElementById('global-modal');
    if (!this.container) {
      this.container = document.createElement('div');
      this.container.id = 'global-modal';
      this.container.className = 'modal-backdrop hidden';
      document.body.appendChild(this.container);
    }

    // Dismiss on clicking backdrop outside of modal card
    this.container.onclick = (e) => {
      if (e.target === this.container) {
        this.close();
      }
    };
  },

  open({ title, content, onSubmit, onOpen, width = 520 }) {
    this.init();
    this.container.innerHTML = `
      <div class="auth-card" style="max-width: ${width}px; width: 100%; position: relative; animation: slideIn 0.2s ease;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 12px;">
          <h3 style="font-size: 1.1rem; font-weight: 700; color: var(--text-main); margin: 0;">${title}</h3>
          <button class="btn-icon" id="modal-close-trigger" title="Close" style="cursor: pointer;">
            <i data-lucide="x" style="width: 20px; height: 20px;"></i>
          </button>
        </div>
        <div class="modal-body-content">
          ${content}
        </div>
      </div>
    `;

    // Bind close trigger
    const closeBtn = this.container.querySelector('#modal-close-trigger');
    if (closeBtn) {
      closeBtn.onclick = () => this.close();
    }

    // Initialize icons inside injected markup
    if (window.lucide) {
      window.lucide.createIcons({ root: this.container });
    }

    this.container.classList.remove('hidden');

    // Let the caller wire up its own buttons/inputs once the markup is in the DOM
    if (onOpen) {
      try { onOpen(); } catch (e) { console.error('Modal onOpen failed', e); }
    }

    // Automatically handle form submissions
    if (onSubmit) {
      const form = this.container.querySelector('form');
      if (form) {
        form.onsubmit = async (e) => {
          e.preventDefault();
          const formData = Object.fromEntries(new FormData(form).entries());
          const result = await onSubmit(formData);
          if (result !== false) this.close(); // return false from onSubmit to keep the dialog open
        };
      }
    }
  },

  close() {
    if (this.container) {
      this.container.classList.add('hidden');
      this.container.innerHTML = '';
    }
  },
};