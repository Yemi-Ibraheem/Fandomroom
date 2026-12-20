(() => {
  const DEFAULT_SLOT_COUNT = 10;
  const MAX_SLOTS = 100;
  const MAX_BANK_ITEMS = 100;
  const PRESETS = [5, 10, 20, 30];

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function makeId(prefix = 'rk') {
    return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function labelFromFile(file) {
    return (file?.name || 'Item')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Item';
  }

  function createRankingBuilder(container, options = {}) {
    const onToast = options.onToast || (() => {});
    const maxSlots = options.maxSlots || MAX_SLOTS;
    const maxItems = options.maxItems || MAX_BANK_ITEMS;

    // slots: array of { id, item: { id, label, fileName, imageUrl, file } | null }
    let slots = [];
    // bank: array of unplaced { id, label, fileName, imageUrl, file }
    let bank = [];
    let dragPayload = null; // { source: 'bank', itemId } | { source: 'slot', slotIndex }
    let selectedBankId = null; // tap-to-place fallback

    function initSlots(count = DEFAULT_SLOT_COUNT) {
      slots = Array.from({ length: count }, () => ({ id: makeId('slot'), item: null }));
    }

    function totalImages() {
      return bank.length + slots.filter(s => s.item).length;
    }

    function setSlotCount(nextCount) {
      const clamped = Math.max(2, Math.min(maxSlots, Math.floor(Number(nextCount) || DEFAULT_SLOT_COUNT)));
      if (clamped > slots.length) {
        const toAdd = clamped - slots.length;
        for (let i = 0; i < toAdd; i += 1) {
          slots.push({ id: makeId('slot'), item: null });
        }
      } else if (clamped < slots.length) {
        const removed = slots.splice(clamped);
        // Never lose images: return any placed images from trimmed slots to the right-hand bank
        removed.forEach(s => { if (s.item) bank.push(s.item); });
      }
      render();
    }

    function addFilesToBank(fileList) {
      const files = [...(fileList || [])].filter(f => /^image\/(jpeg|png|webp|gif)$/i.test(f.type));
      if (!files.length) {
        onToast('Use JPG, PNG, WebP, or GIF images.');
        return;
      }
      const remaining = maxItems - totalImages();
      if (remaining <= 0) {
        onToast(`A ranking can have up to ${maxItems} images.`);
        return;
      }
      let skippedSize = 0;
      files.slice(0, remaining).forEach(file => {
        if (file.size > 5 * 1024 * 1024) {
          skippedSize += 1;
          return;
        }
        bank.push({
          id: makeId('img'),
          label: labelFromFile(file),
          fileName: file.name,
          imageUrl: URL.createObjectURL(file),
          file
        });
      });
      if (skippedSize) onToast('Skipped images larger than 5 MB.');
      else if (files.length > remaining) onToast(`Added ${remaining} images (limit ${maxItems}).`);
      render();
    }

    function assignFileToSlot(slotIndex, file) {
      if (!file || !/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
        onToast('Use a JPG, PNG, WebP, or GIF image.');
        return;
      }
      if (file.size > 5 * 1024 * 1024) {
        onToast('Each image must be 5 MB or smaller.');
        return;
      }
      const slot = slots[slotIndex];
      if (!slot) return;
      if (!slot.item && totalImages() >= maxItems) {
        onToast(`A ranking can have up to ${maxItems} images.`);
        return;
      }
      if (slot.item) bank.push(slot.item);
      slot.item = {
        id: makeId('img'),
        label: labelFromFile(file),
        fileName: file.name,
        imageUrl: URL.createObjectURL(file),
        file
      };
      render();
    }

    function placeBankItemInSlot(itemId, slotIndex) {
      const bankIdx = bank.findIndex(item => item.id === itemId);
      const slot = slots[slotIndex];
      if (bankIdx < 0 || !slot) return;
      const [picked] = bank.splice(bankIdx, 1);
      if (slot.item) bank.splice(bankIdx, 0, slot.item);
      slot.item = picked;
      selectedBankId = null;
      render();
    }

    function moveOrSwapSlots(fromIndex, toIndex) {
      if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0 || fromIndex >= slots.length || toIndex >= slots.length) return;
      const temp = slots[fromIndex].item;
      slots[fromIndex].item = slots[toIndex].item;
      slots[toIndex].item = temp;
      render();
    }

    function returnSlotToBank(slotIndex) {
      const slot = slots[slotIndex];
      if (!slot || !slot.item) return;
      bank.unshift(slot.item);
      slot.item = null;
      render();
    }

    function clearOrRemoveSlot(slotIndex) {
      const slot = slots[slotIndex];
      if (!slot) return;
      if (slot.item) {
        // First click returns the image safely back to the image bank
        bank.unshift(slot.item);
        slot.item = null;
      } else if (slots.length > 2) {
        slots.splice(slotIndex, 1);
      } else {
        onToast('Keep at least 2 ranking slots.');
        return;
      }
      render();
    }

    function moveSlotRow(slotIndex, direction) {
      const target = direction === 'up' ? slotIndex - 1 : slotIndex + 1;
      if (target < 0 || target >= slots.length) return;
      [slots[slotIndex], slots[target]] = [slots[target], slots[slotIndex]];
      render();
    }

    function removeBankItem(itemId) {
      bank = bank.filter(item => item.id !== itemId);
      if (selectedBankId === itemId) selectedBankId = null;
      render();
    }

    function render() {
      const filledCount = slots.filter(s => s.item).length;
      const avatarSvg = `<svg class="rank-slot-avatar" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 12a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9Zm0 2c-4.1 0-7.5 2.2-7.5 5v1h15v-1c0-2.8-3.4-5-7.5-5Z"/></svg>`;

      const slotsHtml = slots.map((slot, index) => {
        const num = String(index + 1).padStart(2, '0');
        const item = slot.item;
        const removeLabel = item ? 'Return image to pool' : 'Remove slot';
        return `
          <div class="rank-slot ${item ? 'is-filled' : ''} ${selectedBankId ? 'is-tap-target' : ''}" data-slot-index="${index}">
            <div class="rank-slot-num">${num}</div>
            <div class="rank-slot-thumb" ${item ? `draggable="true" data-drag-slot="${index}" title="Drag to another rank or back to pool"` : ''}>
              ${item ? `<img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.label)}">` : avatarSvg}
            </div>
            <div class="rank-slot-main">
              ${item ? `
                <div class="rank-slot-fields">
                  <input class="rank-slot-name" type="text" maxlength="100" value="${escapeHtml(item.label)}" data-slot-name="${index}" placeholder="Name for #${num}" aria-label="Name for rank ${num}">
                  <button type="button" class="rank-slot-file-chip" data-slot-choose="${index}" title="Replace image (${escapeHtml(item.fileName || item.label)})">
                    <b>Replace</b><span>${escapeHtml(item.fileName || item.label)}</span>
                  </button>
                </div>
              ` : `
                <div class="rank-slot-drop">
                  <button type="button" class="rank-slot-choose" data-slot-choose="${index}">Choose file</button>
                  <span>or drag an image here</span>
                </div>
              `}
              <input type="file" class="visually-hidden" data-rank-slot-input="${index}" accept="image/jpeg,image/png,image/webp,image/gif" tabindex="-1" aria-label="Choose image for rank ${num}">
            </div>
            <div class="rank-slot-actions">
              <button type="button" class="rank-slot-btn" data-slot-move="up" data-slot-index="${index}" aria-label="Move rank ${num} up" title="Move up" ${index === 0 ? 'disabled' : ''}>↑</button>
              <button type="button" class="rank-slot-btn" data-slot-move="down" data-slot-index="${index}" aria-label="Move rank ${num} down" title="Move down" ${index === slots.length - 1 ? 'disabled' : ''}>↓</button>
              <button type="button" class="rank-slot-btn remove" data-slot-clear="${index}" aria-label="${removeLabel}" title="${removeLabel}" ${!item && slots.length <= 2 ? 'disabled' : ''}>×</button>
            </div>
          </div>
        `;
      }).join('');

      const bankTilesHtml = bank.length
        ? bank.map(item => `
            <div
              class="rank-bank-tile ${selectedBankId === item.id ? 'is-selected' : ''}"
              draggable="true"
              tabindex="0"
              data-bank-item="${escapeHtml(item.id)}"
              title="${escapeHtml(item.label)}"
            >
              <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.label)}" loading="lazy">
              <span class="rank-bank-caption">${escapeHtml(item.label)}</span>
              <button type="button" class="rank-bank-delete" data-delete-bank="${escapeHtml(item.id)}" aria-label="Remove ${escapeHtml(item.label)}" title="Remove image">×</button>
            </div>
          `).join('')
        : `
            <div class="rank-bank-empty" data-trigger-bank-upload>
              <strong>Add images to your pool</strong>
              Click “＋ Add images” or drop JPG, PNG, WebP, or GIF files here — then drag each image into a ranking slot on the left.
            </div>
          `;

      container.innerHTML = `
        <div class="rank-builder">
          <div class="rank-slots-col">
            <div class="rank-count-bar">
              <label class="rank-count-control">
                <span>Ranking 01 to</span>
                <input type="number" class="rank-count-input" data-slot-count-input min="2" max="${maxSlots}" value="${slots.length}" aria-label="Number of ranking slots">
              </label>
              <div class="rank-presets" role="group" aria-label="Quick slot counts">
                ${PRESETS.map(n => `<button type="button" class="rank-preset-btn ${slots.length === n ? 'active' : ''}" data-slot-preset="${n}">Top ${n}</button>`).join('')}
              </div>
            </div>
            <div class="rank-slots-list">${slotsHtml}</div>
            <button type="button" class="rank-add-slot-btn" data-add-rank-slot ${slots.length >= maxSlots ? 'disabled' : ''}>＋ Add another ranking</button>
          </div>
          <aside class="rank-bank-col" data-bank-dropzone>
            <div class="rank-bank-head">
              <div class="rank-bank-heading">
                <h3>Image pool</h3>
                <p>Drag and drop into a ranking number</p>
              </div>
              <button type="button" class="rank-bank-upload" data-trigger-bank-upload>＋ Add images</button>
              <input type="file" class="visually-hidden" data-rank-bank-input accept="image/jpeg,image/png,image/webp,image/gif" multiple tabindex="-1" aria-label="Add images to pool">
            </div>
            <div class="rank-bank-stats">
              <span class="rank-bank-pill">${filledCount} / ${slots.length} ranked</span>
              <span>${bank.length} in pool · max ${maxItems}</span>
            </div>
            <div class="rank-bank-grid">${bankTilesHtml}</div>
            <div class="rank-bank-tip">${selectedBankId ? 'Click any ranking slot on the left to place this image.' : 'Tip: You can also click an image then click a slot, or drag images between slots to swap.'}</div>
          </aside>
        </div>
      `;

      bindEvents();
    }

    function bindEvents() {
      // Slot count input
      const countInput = container.querySelector('[data-slot-count-input]');
      if (countInput) {
        countInput.addEventListener('change', () => setSlotCount(countInput.value));
        countInput.addEventListener('keydown', event => {
          if (event.key === 'Enter') {
            event.preventDefault();
            setSlotCount(countInput.value);
          }
        });
      }

      // Quick preset buttons (Top 5, 10, 20, 30)
      container.querySelectorAll('[data-slot-preset]').forEach(btn => {
        btn.addEventListener('click', () => setSlotCount(Number(btn.dataset.slotPreset)));
      });

      // Add another ranking button
      container.querySelector('[data-add-rank-slot]')?.addEventListener('click', () => {
        if (slots.length >= maxSlots) { onToast(`Maximum ${maxSlots} ranking slots.`); return; }
        slots.push({ id: makeId('slot'), item: null });
        render();
      });

      // Right-hand Image Bank upload triggers
      const bankInput = container.querySelector('[data-rank-bank-input]');
      container.querySelectorAll('[data-trigger-bank-upload]').forEach(el => {
        el.addEventListener('click', () => bankInput?.click());
      });
      bankInput?.addEventListener('change', event => {
        addFilesToBank(event.target.files);
        event.target.value = '';
      });

      // Slot name editing
      container.querySelectorAll('[data-slot-name]').forEach(input => {
        input.addEventListener('input', () => {
          const idx = Number(input.dataset.slotName);
          if (slots[idx]?.item) slots[idx].item.label = input.value;
        });
      });

      // Per-slot Choose file / Replace buttons
      container.querySelectorAll('[data-slot-choose]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          const idx = btn.dataset.slotChoose;
          container.querySelector(`[data-rank-slot-input="${idx}"]`)?.click();
        });
      });
      container.querySelectorAll('[data-rank-slot-input]').forEach(input => {
        input.addEventListener('change', event => {
          const idx = Number(input.dataset.rankSlotInput);
          const file = event.target.files?.[0];
          if (file) assignFileToSlot(idx, file);
          event.target.value = '';
        });
      });

      // Slot Up / Down / Clear-or-Remove controls
      container.querySelectorAll('[data-slot-move]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          moveSlotRow(Number(btn.dataset.slotIndex), btn.dataset.slotMove);
        });
      });
      container.querySelectorAll('[data-slot-clear]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          clearOrRemoveSlot(Number(btn.dataset.slotClear));
        });
      });

      // Right-hand bank tile drag & tap-to-select & delete
      container.querySelectorAll('[data-delete-bank]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          removeBankItem(btn.dataset.deleteBank);
        });
      });
      container.querySelectorAll('[data-bank-item]').forEach(tile => {
        const itemId = tile.dataset.bankItem;
        tile.addEventListener('dragstart', event => {
          dragPayload = { source: 'bank', itemId };
          tile.classList.add('is-dragging');
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', itemId);
        });
        tile.addEventListener('dragend', () => {
          dragPayload = null;
          tile.classList.remove('is-dragging');
          container.querySelectorAll('.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
        });
        tile.addEventListener('click', event => {
          if (event.target.closest('[data-delete-bank]')) return;
          selectedBankId = selectedBankId === itemId ? null : itemId;
          render();
        });
      });

      // Drag from filled slot thumbnails (swap between slots or return to bank)
      container.querySelectorAll('[data-drag-slot]').forEach(thumb => {
        const slotIndex = Number(thumb.dataset.dragSlot);
        const slotRow = thumb.closest('.rank-slot');
        thumb.addEventListener('dragstart', event => {
          dragPayload = { source: 'slot', slotIndex };
          slotRow?.classList.add('is-dragging');
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', `slot:${slotIndex}`);
        });
        thumb.addEventListener('dragend', () => {
          dragPayload = null;
          slotRow?.classList.remove('is-dragging');
          container.querySelectorAll('.is-drag-over').forEach(el => el.classList.remove('is-drag-over'));
        });
      });

      // Drop targets on each ranking slot (accepts bank tile, another slot, or desktop file!)
      container.querySelectorAll('.rank-slot[data-slot-index]').forEach(slotEl => {
        const slotIndex = Number(slotEl.dataset.slotIndex);
        slotEl.addEventListener('dragover', event => {
          const hasFiles = event.dataTransfer?.types?.includes('Files');
          if (!dragPayload && !hasFiles) return;
          event.preventDefault();
          slotEl.classList.add('is-drag-over');
        });
        slotEl.addEventListener('dragleave', event => {
          if (!slotEl.contains(event.relatedTarget)) slotEl.classList.remove('is-drag-over');
        });
        slotEl.addEventListener('drop', event => {
          slotEl.classList.remove('is-drag-over');
          if (dragPayload?.source === 'bank') {
            event.preventDefault();
            placeBankItemInSlot(dragPayload.itemId, slotIndex);
            dragPayload = null;
            return;
          }
          if (dragPayload?.source === 'slot') {
            event.preventDefault();
            moveOrSwapSlots(dragPayload.slotIndex, slotIndex);
            dragPayload = null;
            return;
          }
          const files = event.dataTransfer?.files;
          if (files?.length) {
            event.preventDefault();
            assignFileToSlot(slotIndex, files[0]);
            if (files.length > 1) addFilesToBank([...files].slice(1));
          }
        });
        slotEl.addEventListener('click', event => {
          if (!selectedBankId) return;
          if (event.target.closest('input, button')) return;
          placeBankItemInSlot(selectedBankId, slotIndex);
        });
      });

      // Drop target on right-hand image bank (accepts desktop files OR dragged slot items to unrank)
      const bankZone = container.querySelector('[data-bank-dropzone]');
      if (bankZone) {
        bankZone.addEventListener('dragover', event => {
          const hasFiles = event.dataTransfer?.types?.includes('Files');
          if (dragPayload?.source !== 'slot' && !hasFiles) return;
          event.preventDefault();
          bankZone.classList.add('is-drag-over');
        });
        bankZone.addEventListener('dragleave', event => {
          if (!bankZone.contains(event.relatedTarget)) bankZone.classList.remove('is-drag-over');
        });
        bankZone.addEventListener('drop', event => {
          bankZone.classList.remove('is-drag-over');
          if (dragPayload?.source === 'slot') {
            event.preventDefault();
            returnSlotToBank(dragPayload.slotIndex);
            dragPayload = null;
            return;
          }
          if (event.dataTransfer?.files?.length) {
            event.preventDefault();
            addFilesToBank(event.dataTransfer.files);
          }
        });
      }
    }

    function getItems() {
      return slots
        .filter(s => s.item)
        .map(s => ({
          label: (s.item.label || '').trim(),
          file: s.item.file,
          imageUrl: s.item.imageUrl
        }));
    }

    function seed(seedBank = [], seedSlots = [], slotCount = DEFAULT_SLOT_COUNT) {
      initSlots(slotCount);
      bank = seedBank.map(item => ({
        id: item.id || makeId('img'),
        label: item.label || 'Item',
        fileName: item.fileName || `${item.label || 'image'}.jpg`,
        imageUrl: item.imageUrl || '',
        file: item.file || null
      }));
      seedSlots.forEach((item, idx) => {
        if (slots[idx] && item) {
          slots[idx].item = {
            id: item.id || makeId('img'),
            label: item.label || 'Item',
            fileName: item.fileName || `${item.label || 'image'}.jpg`,
            imageUrl: item.imageUrl || '',
            file: item.file || null
          };
        }
      });
      selectedBankId = null;
      dragPayload = null;
      render();
    }

    function reset() {
      bank = [];
      selectedBankId = null;
      dragPayload = null;
      initSlots(DEFAULT_SLOT_COUNT);
      render();
    }

    initSlots(DEFAULT_SLOT_COUNT);
    render();
    return { getItems, reset, setSlotCount, seed, render };
  }

  globalThis.FandomRoomRankingBuilder = {
    createBuilder: createRankingBuilder
  };
})();
