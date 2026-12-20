(() => {
  const TIER_COLORS = [
    '#ff7f7f', '#ffbf7f', '#ffdf7f', '#ffff7f', '#bfff7f', '#7fff7f',
    '#7fffff', '#7fbfff', '#7f7fff', '#ff7fff', '#bf7fbf', '#cfcfcf'
  ];

  const DEFAULT_TIERS = [
    { id: 'tier-s', label: 'S', color: '#ff7f7f' },
    { id: 'tier-a', label: 'A', color: '#ffbf7f' },
    { id: 'tier-b', label: 'B', color: '#ffdf7f' },
    { id: 'tier-c', label: 'C', color: '#ffff7f' },
    { id: 'tier-d', label: 'D', color: '#bfff7f' }
  ];

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, char => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
  }

  function makeId(prefix = 'id') {
    return `${prefix}-${Math.random().toString(36).slice(2, 9)}`;
  }

  function labelFromFile(file) {
    return (file?.name || 'Image')
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim()
      .slice(0, 100) || 'Image';
  }

  function createTierListBoard(container, options = {}) {
    const editable = options.editable !== false;
    const allowUpload = options.allowUpload !== false;
    const maxItems = options.maxItems || 100;
    const maxTiers = options.maxTiers || 12;
    const onToast = options.onToast || (() => {});

    let tiers = (options.tiers && options.tiers.length
      ? options.tiers
      : DEFAULT_TIERS
    ).map((t, index) => ({
      id: t.id || `tier-${index + 1}`,
      label: t.label || String.fromCharCode(65 + index),
      color: /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : TIER_COLORS[index % TIER_COLORS.length]
    }));

    // Each item: { id, label, imageUrl, file, tierKey } (tierKey === null means in bottom pool)
    let items = (options.items || []).map(item => ({
      id: item.id || makeId('item'),
      label: item.label || 'Image',
      imageUrl: item.imageUrl || item.image_url || '',
      file: item.file || null,
      tierKey: item.tierKey ?? item.tier_key ?? null
    }));

    let openSettingsTierId = null;
    let draggingItemId = null;
    let selectedItemId = null; // Tap-to-place fallback for touch & keyboard

    function addFiles(fileList) {
      const files = [...(fileList || [])].filter(file => /^image\/(jpeg|png|webp|gif)$/i.test(file.type));
      if (!files.length) {
        onToast('Use JPG, PNG, WebP, or GIF images.');
        return;
      }
      const remaining = maxItems - items.length;
      if (remaining <= 0) {
        onToast(`A tier list can have up to ${maxItems} images.`);
        return;
      }
      let skippedSize = 0;
      files.slice(0, remaining).forEach(file => {
        if (file.size > 5 * 1024 * 1024) {
          skippedSize += 1;
          return;
        }
        items.push({
          id: makeId('item'),
          label: labelFromFile(file),
          imageUrl: URL.createObjectURL(file),
          file,
          tierKey: null
        });
      });
      if (skippedSize) onToast('Skipped images larger than 5 MB.');
      else if (files.length > remaining) onToast(`Added ${remaining} images (limit ${maxItems}).`);
      render();
    }

    function moveTier(tierId, direction) {
      const index = tiers.findIndex(t => t.id === tierId);
      const target = direction === 'up' ? index - 1 : index + 1;
      if (index < 0 || target < 0 || target >= tiers.length) return;
      [tiers[index], tiers[target]] = [tiers[target], tiers[index]];
      render();
    }

    function addTier(atIndex = tiers.length) {
      if (tiers.length >= maxTiers) {
        onToast(`You can have up to ${maxTiers} tiers.`);
        return;
      }
      const nextColor = TIER_COLORS[tiers.length % TIER_COLORS.length];
      const newTier = {
        id: makeId('tier'),
        label: `Tier ${tiers.length + 1}`,
        color: nextColor
      };
      tiers.splice(Math.max(0, Math.min(atIndex, tiers.length)), 0, newTier);
      openSettingsTierId = null;
      render();
      const input = container.querySelector(`[data-tier-label="${CSS.escape(newTier.id)}"]`);
      if (input) { input.focus(); input.select(); }
    }

    function clearTier(tierId) {
      items.forEach(item => {
        if (item.tierKey === tierId) item.tierKey = null;
      });
      openSettingsTierId = null;
      render();
    }

    function deleteTier(tierId) {
      if (tiers.length <= 1) {
        onToast('Keep at least one tier.');
        return;
      }
      items.forEach(item => {
        if (item.tierKey === tierId) item.tierKey = null;
      });
      tiers = tiers.filter(t => t.id !== tierId);
      openSettingsTierId = null;
      render();
    }

    function moveItemToTier(itemId, targetTierKey, beforeItemId = null) {
      const idx = items.findIndex(i => i.id === itemId);
      if (idx < 0) return;
      const [moved] = items.splice(idx, 1);
      moved.tierKey = targetTierKey;
      if (beforeItemId && beforeItemId !== itemId) {
        const beforeIdx = items.findIndex(i => i.id === beforeItemId);
        if (beforeIdx >= 0) {
          items.splice(beforeIdx, 0, moved);
          selectedItemId = null;
          render();
          return;
        }
      }
      items.push(moved);
      selectedItemId = null;
      render();
    }

    function removeOrUnrankItem(itemId) {
      const item = items.find(i => i.id === itemId);
      if (!item) return;
      if (item.tierKey !== null) {
        item.tierKey = null;
      } else {
        items = items.filter(i => i.id !== itemId);
      }
      if (selectedItemId === itemId) selectedItemId = null;
      render();
    }

    function renderTile(item, inPool = false) {
      const isSelected = selectedItemId === item.id;
      const removeTitle = inPool ? 'Remove image' : 'Move back to pool';
      return `
        <div
          class="tier-item ${editable ? 'draggable' : ''} ${isSelected ? 'is-selected' : ''}"
          data-item-id="${escapeHtml(item.id)}"
          ${editable ? 'draggable="true" tabindex="0"' : ''}
          title="${escapeHtml(item.label)}"
        >
          <img src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.label)}" loading="lazy">
          <span class="tier-item-caption">${escapeHtml(item.label)}</span>
          ${editable ? `<button type="button" class="tier-item-remove" data-remove-item="${escapeHtml(item.id)}" aria-label="${removeTitle}" title="${removeTitle}">×</button>` : ''}
        </div>
      `;
    }

    function render() {
      const poolItems = items.filter(i => !i.tierKey || !tiers.some(t => t.id === i.tierKey));

      const rowsHtml = tiers.map((tier, index) => {
        const tierItems = items.filter(i => i.tierKey === tier.id);
        const settingsOpen = openSettingsTierId === tier.id;
        return `
          <div class="tier-row ${editable ? '' : 'readonly'}" data-tier-row="${escapeHtml(tier.id)}">
            <div class="tier-label-cell" style="--tier-color: ${escapeHtml(tier.color)}">
              ${editable
                ? `<textarea class="tier-label-input" data-tier-label="${escapeHtml(tier.id)}" maxlength="40" rows="1" aria-label="Tier name">${escapeHtml(tier.label)}</textarea>`
                : `<span class="tier-label-text">${escapeHtml(tier.label)}</span>`
              }
            </div>
            <div class="tier-dropzone ${editable && selectedItemId ? 'is-tap-target' : ''}" data-drop-tier="${escapeHtml(tier.id)}">
              ${tierItems.length
                ? tierItems.map(item => renderTile(item, false)).join('')
                : (editable ? '<span class="tier-dropzone-empty">Drop images here</span>' : '')
              }
            </div>
            ${editable ? `
              <div class="tier-controls">
                <button type="button" class="tier-settings-btn" data-tier-settings="${escapeHtml(tier.id)}" aria-label="Tier settings" aria-expanded="${settingsOpen}" title="Tier settings">⚙</button>
                <div class="tier-move-stack">
                  <button type="button" class="tier-move-btn" data-tier-move="up" data-tier-id="${escapeHtml(tier.id)}" aria-label="Move tier up" title="Move tier up" ${index === 0 ? 'disabled' : ''}>▲</button>
                  <button type="button" class="tier-move-btn" data-tier-move="down" data-tier-id="${escapeHtml(tier.id)}" aria-label="Move tier down" title="Move tier down" ${index === tiers.length - 1 ? 'disabled' : ''}>▼</button>
                </div>
              </div>
              <div class="tier-settings-popover" data-tier-popover="${escapeHtml(tier.id)}" ${settingsOpen ? '' : 'hidden'}>
                <div class="tier-settings-title">
                  <span>Tier color & row</span>
                  <button type="button" class="tier-settings-close" data-close-popover aria-label="Close settings">×</button>
                </div>
                <div class="tier-color-grid">
                  ${TIER_COLORS.map(color => `
                    <button
                      type="button"
                      class="tier-color-swatch ${tier.color.toLowerCase() === color.toLowerCase() ? 'active' : ''}"
                      style="background:${color}"
                      data-set-color="${color}"
                      data-tier-id="${escapeHtml(tier.id)}"
                      aria-label="Set tier color ${color}"
                    ></button>
                  `).join('')}
                </div>
                <div class="tier-settings-actions">
                  <button type="button" data-add-above="${escapeHtml(tier.id)}">＋ Row above</button>
                  <button type="button" data-add-below="${escapeHtml(tier.id)}">＋ Row below</button>
                  <button type="button" data-clear-tier="${escapeHtml(tier.id)}">Clear images</button>
                  <button type="button" class="danger" data-delete-tier="${escapeHtml(tier.id)}" ${tiers.length <= 1 ? 'disabled' : ''}>Delete tier</button>
                </div>
              </div>
            ` : ''}
          </div>
        `;
      }).join('');

      const showPool = editable || poolItems.length > 0;
      const poolHtml = showPool ? `
        <div class="tier-pool-section" data-pool-section>
          <div class="tier-pool-head">
            <div class="tier-pool-title">
              <span>${editable ? 'Image pool' : 'Unranked images'}</span>
              <span class="tier-pool-count">${poolItems.length} unranked · ${items.length} total</span>
            </div>
            ${editable && allowUpload ? `
              <div class="tier-pool-actions">
                <button type="button" class="tier-upload-btn" data-add-images>＋ Add images</button>
                <input type="file" class="visually-hidden" data-tier-file-input accept="image/jpeg,image/png,image/webp,image/gif" multiple tabindex="-1" aria-label="Add tier list images">
              </div>
            ` : ''}
          </div>
          <div class="tier-pool-tray ${editable && selectedItemId ? 'is-tap-target' : ''}" data-drop-tier="__pool__">
            ${poolItems.length
              ? poolItems.map(item => renderTile(item, true)).join('')
              : `<div class="tier-pool-empty"><strong>${items.length ? 'All images placed!' : 'Add images to start your tier list'}</strong>${items.length ? 'Drag any image back down here to unrank it, or add more images.' : 'Click “＋ Add images” or drop JPG, PNG, WebP, or GIF files here. Then drag each image into a tier above.'}</div>`
            }
          </div>
        </div>
      ` : '';

      container.innerHTML = `
        <div class="tier-workspace">
          <div class="tier-board">${rowsHtml}</div>
          ${editable ? `
            <div class="tier-board-toolbar">
              <button type="button" class="tier-add-row-btn" data-add-tier-end>＋ Add tier</button>
              <span class="tier-tip">${selectedItemId ? 'Tap any tier row to place the selected image.' : 'Drag images into tiers, click a tier name to edit, or use ▲ ▼ to reorder rows.'}</span>
            </div>
          ` : ''}
          ${poolHtml}
        </div>
      `;

      bindEvents();
    }

    function bindEvents() {
      if (!editable) return;

      // Tier label editing + auto-size height so the label stays centered inside the solid color cell
      const autoSizeLabel = el => {
        el.style.height = 'auto';
        el.style.height = `${Math.max(26, el.scrollHeight)}px`;
      };
      container.querySelectorAll('[data-tier-label]').forEach(textarea => {
        autoSizeLabel(textarea);
        textarea.addEventListener('input', event => {
          const tier = tiers.find(t => t.id === textarea.dataset.tierLabel);
          if (tier) tier.label = event.target.value;
          autoSizeLabel(textarea);
        });
      });

      // Move tier up / down
      container.querySelectorAll('[data-tier-move]').forEach(btn => {
        btn.addEventListener('click', () => moveTier(btn.dataset.tierId, btn.dataset.tierMove));
      });

      // Settings popover toggle
      container.querySelectorAll('[data-tier-settings]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          const id = btn.dataset.tierSettings;
          openSettingsTierId = openSettingsTierId === id ? null : id;
          render();
        });
      });

      container.querySelectorAll('[data-close-popover]').forEach(btn => {
        btn.addEventListener('click', () => { openSettingsTierId = null; render(); });
      });

      container.querySelectorAll('[data-set-color]').forEach(btn => {
        btn.addEventListener('click', () => {
          const tier = tiers.find(t => t.id === btn.dataset.tierId);
          if (tier) { tier.color = btn.dataset.setColor; render(); }
        });
      });

      container.querySelectorAll('[data-add-above]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = tiers.findIndex(t => t.id === btn.dataset.addAbove);
          addTier(idx);
        });
      });

      container.querySelectorAll('[data-add-below]').forEach(btn => {
        btn.addEventListener('click', () => {
          const idx = tiers.findIndex(t => t.id === btn.dataset.addBelow);
          addTier(idx + 1);
        });
      });

      container.querySelectorAll('[data-clear-tier]').forEach(btn => {
        btn.addEventListener('click', () => clearTier(btn.dataset.clearTier));
      });

      container.querySelectorAll('[data-delete-tier]').forEach(btn => {
        btn.addEventListener('click', () => deleteTier(btn.dataset.deleteTier));
      });

      const addEndBtn = container.querySelector('[data-add-tier-end]');
      if (addEndBtn) addEndBtn.addEventListener('click', () => addTier(tiers.length));

      // Upload images button & file input
      const uploadBtn = container.querySelector('[data-add-images]');
      const fileInput = container.querySelector('[data-tier-file-input]');
      if (uploadBtn && fileInput) {
        uploadBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', event => {
          addFiles(event.target.files);
          event.target.value = '';
        });
      }

      // Remove / unrank button on tiles
      container.querySelectorAll('[data-remove-item]').forEach(btn => {
        btn.addEventListener('click', event => {
          event.stopPropagation();
          removeOrUnrankItem(btn.dataset.removeItem);
        });
      });

      // Drag and drop on tiles + tap-to-select fallback
      container.querySelectorAll('.tier-item[data-item-id]').forEach(tile => {
        const itemId = tile.dataset.itemId;
        tile.addEventListener('dragstart', event => {
          draggingItemId = itemId;
          tile.classList.add('is-dragging');
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', itemId);
        });
        tile.addEventListener('dragend', () => {
          draggingItemId = null;
          tile.classList.remove('is-dragging');
          container.querySelectorAll('.is-drag-over, .drop-before').forEach(el => {
            el.classList.remove('is-drag-over', 'drop-before');
          });
        });
        tile.addEventListener('dragover', event => {
          if (!draggingItemId || draggingItemId === itemId) return;
          event.preventDefault();
          event.stopPropagation();
          tile.classList.add('drop-before');
        });
        tile.addEventListener('dragleave', () => tile.classList.remove('drop-before'));
        tile.addEventListener('drop', event => {
          if (!draggingItemId || draggingItemId === itemId) return;
          event.preventDefault();
          event.stopPropagation();
          tile.classList.remove('drop-before');
          const zone = tile.closest('[data-drop-tier]');
          const targetKey = zone?.dataset.dropTier === '__pool__' ? null : (zone?.dataset.dropTier || null);
          moveItemToTier(draggingItemId, targetKey, itemId);
        });
        tile.addEventListener('click', event => {
          if (event.target.closest('[data-remove-item]')) return;
          event.stopPropagation();
          selectedItemId = selectedItemId === itemId ? null : itemId;
          render();
        });
      });

      // Drop zones (tiers + bottom pool)
      container.querySelectorAll('[data-drop-tier]').forEach(zone => {
        const isPool = zone.dataset.dropTier === '__pool__';
        const targetKey = isPool ? null : zone.dataset.dropTier;

        zone.addEventListener('dragover', event => {
          const hasFiles = event.dataTransfer?.types?.includes('Files');
          if (!draggingItemId && !(isPool && allowUpload && hasFiles)) return;
          event.preventDefault();
          zone.classList.add('is-drag-over');
        });
        zone.addEventListener('dragleave', event => {
          if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-drag-over');
        });
        zone.addEventListener('drop', event => {
          zone.classList.remove('is-drag-over');
          if (draggingItemId) {
            event.preventDefault();
            moveItemToTier(draggingItemId, targetKey);
            return;
          }
          if (isPool && allowUpload && event.dataTransfer?.files?.length) {
            event.preventDefault();
            addFiles(event.dataTransfer.files);
          }
        });
        zone.addEventListener('click', event => {
          if (!selectedItemId || event.target.closest('.tier-item')) return;
          moveItemToTier(selectedItemId, targetKey);
        });
      });
    }

    // Export current tier list as a crisp PNG image using HTML5 Canvas
    async function exportToPng(title = 'Fandom Room Tier List') {
      const boardWidth = 1080;
      const labelWidth = 148;
      const tileSize = 104;
      const gap = 8;
      const pad = 10;
      const contentWidth = boardWidth - labelWidth - pad * 2;
      const perRow = Math.max(1, Math.floor((contentWidth + gap) / (tileSize + gap)));
      const headerHeight = 68;
      const footerHeight = 40;

      const rowLayouts = tiers.map(tier => {
        const tierItems = items.filter(i => i.tierKey === tier.id);
        const rows = Math.max(1, Math.ceil(tierItems.length / perRow));
        const height = Math.max(116, pad * 2 + rows * tileSize + (rows - 1) * gap);
        return { tier, tierItems, height };
      });

      const totalHeight = headerHeight + rowLayouts.reduce((sum, r) => sum + r.height + 3, 0) + footerHeight;
      const canvas = document.createElement('canvas');
      canvas.width = boardWidth;
      canvas.height = totalHeight;
      const ctx = canvas.getContext('2d');

      // Background
      ctx.fillStyle = '#10110f';
      ctx.fillRect(0, 0, boardWidth, totalHeight);

      // Header
      ctx.fillStyle = '#f2f3ec';
      ctx.font = '800 26px Manrope, Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(title.slice(0, 62), 20, headerHeight / 2);

      // Load all images with CORS enabled
      const loadedImages = new Map();
      await Promise.all(items.map(item => new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => { loadedImages.set(item.id, img); resolve(); };
        img.onerror = () => resolve();
        img.src = item.imageUrl;
      })));

      let y = headerHeight;
      for (const layout of rowLayouts) {
        // Row background
        ctx.fillStyle = '#1a1d18';
        ctx.fillRect(0, y, boardWidth, layout.height);

        // Label cell
        ctx.fillStyle = layout.tier.color;
        ctx.fillRect(0, y, labelWidth, layout.height);

        // Label text (centered, wrapped up to 3 lines)
        ctx.fillStyle = '#111111';
        ctx.font = '800 22px Manrope, Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const words = (layout.tier.label || '').split(/\s+/);
        const lines = [];
        let line = '';
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > labelWidth - 18 && line) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);
        const lineHeight = 26;
        const startY = y + layout.height / 2 - ((lines.length - 1) * lineHeight) / 2;
        lines.slice(0, 3).forEach((textLine, i) => {
          ctx.fillText(textLine, labelWidth / 2, startY + i * lineHeight, labelWidth - 14);
        });
        ctx.textAlign = 'left';

        // Draw placed images (cover crop)
        layout.tierItems.forEach((item, idx) => {
          const col = idx % perRow;
          const r = Math.floor(idx / perRow);
          const x = labelWidth + pad + col * (tileSize + gap);
          const iy = y + pad + r * (tileSize + gap);
          const img = loadedImages.get(item.id);
          if (img) {
            const scale = Math.max(tileSize / img.width, tileSize / img.height);
            const sw = tileSize / scale;
            const sh = tileSize / scale;
            const sx = (img.width - sw) / 2;
            const sy = (img.height - sh) / 2;
            ctx.drawImage(img, sx, sy, sw, sh, x, iy, tileSize, tileSize);
          } else {
            ctx.fillStyle = '#2d3129';
            ctx.fillRect(x, iy, tileSize, tileSize);
          }
        });

        y += layout.height + 3;
      }

      // Watermark footer
      ctx.fillStyle = '#72796c';
      ctx.font = '700 14px Inter, system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText('Made on fandomroom.com', 20, totalHeight - footerHeight / 2);

      const safeSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tier-list';
      const link = document.createElement('a');
      link.download = `${safeSlug}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    }

    function getData() {
      const cleanTiers = tiers.map((t, index) => ({
        id: t.id,
        label: (t.label || '').trim() || `Tier ${index + 1}`,
        color: t.color
      }));
      const validIds = new Set(cleanTiers.map(t => t.id));
      // Order items by tier order, then pool items
      const ordered = [];
      for (const tier of cleanTiers) {
        items.filter(i => i.tierKey === tier.id).forEach(i => ordered.push({ ...i, tier_key: tier.id }));
      }
      items.filter(i => !i.tierKey || !validIds.has(i.tierKey)).forEach(i => ordered.push({ ...i, tier_key: null }));
      return {
        tiers: cleanTiers,
        items: ordered
      };
    }

    function reset() {
      tiers = DEFAULT_TIERS.map(t => ({ ...t }));
      items = [];
      openSettingsTierId = null;
      selectedItemId = null;
      draggingItemId = null;
      render();
    }

    render();
    return { getData, reset, exportToPng, render };
  }

  globalThis.FandomRoomTierList = {
    createBoard: createTierListBoard,
    DEFAULT_TIERS,
    TIER_COLORS
  };
})();
