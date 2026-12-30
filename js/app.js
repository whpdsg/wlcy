/*!
 * 叠序 2048 · 界面与交互
 */
(function () {
  'use strict';

  const { Game2048, DIRECTIONS } = window.Game2048;
  const STORAGE_KEY = 'diesu-2048-best-v1';
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SLIDE_MS = prefersReducedMotion ? 0 : 130;
  const SWIPE_THRESHOLD = 24;

  const dom = {
    board: document.getElementById('board'),
    tileLayer: document.getElementById('tile-layer'),
    score: document.getElementById('score'),
    best: document.getElementById('best'),
    scoreCard: document.getElementById('score-card'),
    bestCard: document.getElementById('best-card'),
    scoreGain: document.getElementById('score-gain'),
    undoButton: document.getElementById('undo-button'),
    newGameButton: document.getElementById('new-game-button'),
    winOverlay: document.getElementById('win-overlay'),
    gameOverOverlay: document.getElementById('game-over-overlay'),
    continueButton: document.getElementById('continue-button'),
    winNewGameButton: document.getElementById('win-new-game-button'),
    retryButton: document.getElementById('retry-button'),
    overUndoButton: document.getElementById('over-undo-button'),
    finalScore: document.getElementById('final-score'),
    confettiLayer: document.getElementById('confetti-layer'),
    status: document.querySelector('.status'),
    statusText: document.getElementById('status-text'),
    toast: document.getElementById('toast'),
  };

  const KEY_DIRECTIONS = {
    arrowleft: 'left',
    arrowright: 'right',
    arrowup: 'up',
    arrowdown: 'down',
    a: 'left',
    d: 'right',
    w: 'up',
    s: 'down',
  };

  const tileElements = new Map();
  let game;
  let best = 0;
  let animating = false;
  let queuedDirection = null;
  let animationTimer = null;
  let toastTimer = null;
  let winAcknowledged = false;
  let swipeStart = null;

  function formatNumber(value) {
    return Number(value).toLocaleString('en-US');
  }

  function readBestScore() {
    try {
      const stored = Number(window.localStorage.getItem(STORAGE_KEY));
      return Number.isFinite(stored) && stored > 0 ? Math.floor(stored) : 0;
    } catch (error) {
      return 0;
    }
  }

  function saveBestScore(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(value));
    } catch (error) {
      // 隐私模式或禁用存储时，游戏仍可正常运行，只是不跨会话保留纪录。
    }
  }

  function setStatus(message, celebrating = false) {
    dom.statusText.textContent = message;
    dom.status.classList.toggle('is-celebrating', celebrating);
  }

  function showToast(message) {
    window.clearTimeout(toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.add('is-visible');
    toastTimer = window.setTimeout(() => dom.toast.classList.remove('is-visible'), 1900);
  }

  function bumpClass(element, className) {
    element.classList.remove(className);
    // 读取布局属性，让同一个动画类在连续触发时可以重新开始。
    void element.offsetWidth;
    element.classList.add(className);
  }

  function positionTile(element, row, col) {
    element.style.setProperty('--row', String(row));
    element.style.setProperty('--col', String(col));
  }

  function setTileValue(element, value) {
    const digits = String(value).length;
    const inner = element.firstElementChild;
    element.dataset.value = String(value);
    element.dataset.digits = String(digits);
    inner.dataset.value = String(value);
    inner.textContent = String(value);
  }

  function createTileElement(tile, delay = 0) {
    const element = document.createElement('div');
    element.className = 'tile tile--new';
    element.dataset.id = String(tile.id);
    if (delay > 0) element.style.setProperty('--delay', `${delay}ms`);

    const inner = document.createElement('div');
    inner.className = 'tile__inner';
    element.appendChild(inner);
    setTileValue(element, tile.value);
    positionTile(element, tile.row, tile.col);
    return element;
  }

  function updateBoardLabel() {
    const rows = game.grid
      .map((row, index) => {
        const cells = row.map((tile) => (tile ? tile.value : '空')).join('，');
        return `第 ${index + 1} 行：${cells}`;
      })
      .join('；');
    dom.board.setAttribute(
      'aria-label',
      `2048 棋盘，4 行 4 列。${rows}。使用方向键或 WASD 移动方块。`,
    );
  }

  function syncUndoControls() {
    const unavailable = animating || !game.canUndo;
    dom.undoButton.disabled = unavailable;
    dom.overUndoButton.disabled = unavailable;
    dom.overUndoButton.hidden = !game.canUndo;
  }

  /** 根据核心层状态完整重绘棋盘，用于开局与撤销。 */
  function renderBoard({ stagger = false } = {}) {
    dom.tileLayer.replaceChildren();
    tileElements.clear();
    let visibleIndex = 0;

    for (let row = 0; row < game.size; row += 1) {
      for (let col = 0; col < game.size; col += 1) {
        const tile = game.grid[row][col];
        if (!tile) continue;
        const delay = stagger && !prefersReducedMotion ? visibleIndex * 75 + 60 : 0;
        const element = createTileElement({ id: tile.id, value: tile.value, row, col }, delay);
        dom.tileLayer.appendChild(element);
        tileElements.set(tile.id, element);
        visibleIndex += 1;
      }
    }

    updateBoardLabel();
  }

  function cancelPendingMove() {
    window.clearTimeout(animationTimer);
    animationTimer = null;
    animating = false;
    queuedDirection = null;
  }

  function hideOverlays() {
    dom.winOverlay.hidden = true;
    dom.gameOverOverlay.hidden = true;
    dom.confettiLayer.replaceChildren();
  }

  function resetScoreEffects() {
    dom.scoreGain.classList.remove('is-visible');
    dom.scoreGain.textContent = '';
    dom.scoreCard.classList.remove('is-bumped');
    dom.bestCard.classList.remove('is-bumped');
  }

  function startNewGame({ announce = true } = {}) {
    cancelPendingMove();
    game.reset();
    winAcknowledged = false;
    hideOverlays();
    resetScoreEffects();
    renderBoard({ stagger: true });
    dom.score.textContent = formatNumber(game.score);
    dom.best.textContent = formatNumber(best);
    syncUndoControls();
    setStatus('从一个 2 开始，慢慢叠出 2048。');
    if (announce) showToast('新的一局，开始了');
  }

  function undoLastMove({ fromOverlay = false } = {}) {
    if (animating || !game.undo()) return;

    hideOverlays();
    if (!game.won) winAcknowledged = false;
    resetScoreEffects();
    renderBoard({ stagger: false });
    dom.score.textContent = formatNumber(game.score);
    syncUndoControls();
    setStatus(`已撤销上一步，当前 ${formatNumber(game.score)} 分。`);
    showToast('已撤销上一步');
    if (fromOverlay) dom.board.focus({ preventScroll: true });
  }

  function updateScoreAfterMove(delta) {
    dom.score.textContent = formatNumber(game.score);

    if (delta > 0) {
      dom.scoreGain.textContent = `+${formatNumber(delta)}`;
      bumpClass(dom.scoreGain, 'is-visible');
      bumpClass(dom.scoreCard, 'is-bumped');
    }

    if (game.score > best) {
      best = game.score;
      saveBestScore(best);
      dom.best.textContent = formatNumber(best);
      bumpClass(dom.bestCard, 'is-bumped');
    }
  }

  function launchConfetti() {
    dom.confettiLayer.replaceChildren();
    if (prefersReducedMotion) return;

    const colors = ['#f2b84b', '#ef7450', '#35a497', '#fff3d6', '#6f83d1', '#f58a68'];
    const pieces = 28;

    for (let index = 0; index < pieces; index += 1) {
      const piece = document.createElement('span');
      const angle = (index / pieces) * Math.PI * 2 + (index % 3) * 0.15;
      const distance = 102 + (index % 5) * 22;
      const x = Math.cos(angle) * distance * 1.12;
      const y = Math.sin(angle) * distance * 0.78 + 62;
      piece.className = 'confetti';
      piece.style.setProperty('--x', `${x.toFixed(1)}px`);
      piece.style.setProperty('--y', `${y.toFixed(1)}px`);
      piece.style.setProperty('--rot', `${140 + ((index * 73) % 360)}deg`);
      piece.style.setProperty('--color', colors[index % colors.length]);
      piece.style.setProperty('--w', `${6 + (index % 3) * 2}px`);
      piece.style.setProperty('--h', index % 4 === 0 ? '6px' : `${11 + (index % 3) * 2}px`);
      piece.style.setProperty('--radius', index % 4 === 0 ? '50%' : '2px');
      piece.style.setProperty('--duration', `${880 + (index % 4) * 120}ms`);
      piece.style.setProperty('--delay', `${(index % 5) * 22}ms`);
      dom.confettiLayer.appendChild(piece);
    }
  }

  function showWinOverlay() {
    dom.gameOverOverlay.hidden = true;
    dom.winOverlay.hidden = false;
    setStatus('2048，达成！每一步都算数。', true);
    launchConfetti();
    dom.continueButton.focus({ preventScroll: true });
  }

  function showGameOverOverlay() {
    dom.winOverlay.hidden = true;
    dom.confettiLayer.replaceChildren();
    dom.finalScore.textContent = formatNumber(game.score);
    syncUndoControls();
    dom.gameOverOverlay.hidden = false;
    setStatus('没有可以移动的方向了，再来一局吧。');
    dom.retryButton.focus({ preventScroll: true });
  }

  function completeMove(result) {
    animationTimer = null;

    for (const transition of result.transitions) {
      const element = tileElements.get(transition.id);
      if (!element) continue;

      if (transition.removed) {
        element.remove();
        tileElements.delete(transition.id);
      } else if (transition.merged) {
        setTileValue(element, transition.valueAfter);
        bumpClass(element, 'tile--merged');
      }
    }

    if (result.spawned) {
      const element = createTileElement(result.spawned);
      dom.tileLayer.appendChild(element);
      tileElements.set(result.spawned.id, element);
    }

    updateBoardLabel();
    animating = false;
    syncUndoControls();

    const queued = queuedDirection;
    queuedDirection = null;

    if (result.justWon && !winAcknowledged) {
      showWinOverlay();
      return;
    }
    if (result.gameOver) {
      showGameOverOverlay();
      return;
    }
    if (queued) requestMove(queued);
  }

  function nudgeBoard() {
    bumpClass(dom.board, 'is-blocked');
  }

  function performMove(direction) {
    const result = game.move(direction);

    if (!result.moved) {
      nudgeBoard();
      return;
    }

    animating = true;
    syncUndoControls();
    updateScoreAfterMove(result.scoreDelta);

    if (result.justWon) {
      setStatus('2048，达成！', true);
    } else if (result.gameOver) {
      setStatus('棋盘已经满了，这一局到此为止。');
    } else if (result.scoreDelta > 0) {
      setStatus(`合并成功，+${formatNumber(result.scoreDelta)} 分。`);
    } else {
      setStatus('方块已移动，继续寻找下一次合并。');
    }

    // 清除上一轮的出现/合并动画类，再让现有方块滑向新位置。
    dom.tileLayer.querySelectorAll('.tile--new, .tile--merged').forEach((element) => {
      element.classList.remove('tile--new', 'tile--merged');
    });

    for (const transition of result.transitions) {
      const element = tileElements.get(transition.id);
      if (element) positionTile(element, transition.to.row, transition.to.col);
    }

    if (SLIDE_MS === 0) {
      completeMove(result);
    } else {
      animationTimer = window.setTimeout(() => completeMove(result), SLIDE_MS);
    }
  }

  /** 动画期间最多缓存一次输入，让快速连按也能保持流畅。 */
  function requestMove(direction) {
    if (!DIRECTIONS.includes(direction)) return;
    if (animating) {
      queuedDirection = direction;
      return;
    }
    if (!dom.winOverlay.hidden || !dom.gameOverOverlay.hidden) return;
    performMove(direction);
  }

  function continueAfterWin() {
    dom.winOverlay.hidden = true;
    dom.confettiLayer.replaceChildren();
    winAcknowledged = true;

    if (game.over) {
      showGameOverOverlay();
      return;
    }

    setStatus('继续挑战，去叠出更大的数字。');
    dom.board.focus({ preventScroll: true });
  }

  /* ---------- 输入：键盘、方向按钮与拖拽 ---------- */

  window.addEventListener('keydown', (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))
    ) {
      return;
    }

    const direction = KEY_DIRECTIONS[event.key.toLowerCase()];
    if (!direction) return;
    event.preventDefault();
    requestMove(direction);
  });

  document.querySelectorAll('[data-direction]').forEach((button) => {
    button.addEventListener('click', () => requestMove(button.dataset.direction));
  });

  dom.undoButton.addEventListener('click', () => undoLastMove());
  dom.newGameButton.addEventListener('click', () => startNewGame());
  dom.retryButton.addEventListener('click', () => startNewGame());
  dom.winNewGameButton.addEventListener('click', () => startNewGame());
  dom.continueButton.addEventListener('click', continueAfterWin);
  dom.overUndoButton.addEventListener('click', () => undoLastMove({ fromOverlay: true }));

  dom.board.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.target instanceof Element && event.target.closest('button')) return;
    if (!dom.winOverlay.hidden || !dom.gameOverOverlay.hidden) return;

    swipeStart = { id: event.pointerId, x: event.clientX, y: event.clientY };
    try {
      dom.board.setPointerCapture(event.pointerId);
    } catch (error) {
      // 某些合成事件不支持指针捕获，不影响后续的 pointerup 判定。
    }
  });

  dom.board.addEventListener('pointerup', (event) => {
    if (!swipeStart || swipeStart.id !== event.pointerId) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;

    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_THRESHOLD) return;
    if (Math.abs(dx) >= Math.abs(dy)) {
      requestMove(dx > 0 ? 'right' : 'left');
    } else {
      requestMove(dy > 0 ? 'down' : 'up');
    }
  });

  dom.board.addEventListener('pointercancel', () => {
    swipeStart = null;
  });

  dom.board.addEventListener('lostpointercapture', () => {
    swipeStart = null;
  });

  /* ---------- 启动 ---------- */

  best = readBestScore();
  game = new Game2048();
  dom.best.textContent = formatNumber(best);
  startNewGame({ announce: false });
})();
