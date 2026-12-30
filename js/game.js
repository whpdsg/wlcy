/*!
 * 叠序 2048 · 核心规则
 * 同时支持浏览器全局变量 Game2048 与 Node.js CommonJS。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.Game2048 = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DIRECTIONS = Object.freeze(['left', 'right', 'up', 'down']);
  const WINNING_VALUE = 2048;

  function createEmptyGrid(size) {
    return Array.from({ length: size }, () => Array(size).fill(null));
  }

  function cloneGrid(grid) {
    return grid.map((row) => row.slice());
  }

  function getEmptyCells(grid) {
    const empty = [];
    for (let row = 0; row < grid.length; row += 1) {
      for (let col = 0; col < grid[row].length; col += 1) {
        if (grid[row][col] === null) empty.push({ row, col });
      }
    }
    return empty;
  }

  function getValues(grid) {
    return grid.map((row) => row.map((tile) => (tile ? tile.value : 0)));
  }

  function hasAvailableMoves(grid) {
    const size = grid.length;
    for (let row = 0; row < size; row += 1) {
      for (let col = 0; col < size; col += 1) {
        const tile = grid[row][col];
        if (!tile) return true;
        if (col + 1 < size && grid[row][col + 1] && grid[row][col + 1].value === tile.value) return true;
        if (row + 1 < size && grid[row + 1][col] && grid[row + 1][col].value === tile.value) return true;
      }
    }
    return false;
  }

  /** 按移动方向返回每一条线上的坐标，顺序为「靠近目标边缘 → 远离边缘」。 */
  function getLines(size, direction) {
    const lines = [];
    if (direction === 'left' || direction === 'right') {
      for (let row = 0; row < size; row += 1) {
        const line = [];
        for (let i = 0; i < size; i += 1) {
          line.push({ row, col: direction === 'left' ? i : size - 1 - i });
        }
        lines.push(line);
      }
    } else {
      for (let col = 0; col < size; col += 1) {
        const line = [];
        for (let i = 0; i < size; i += 1) {
          line.push({ row: direction === 'up' ? i : size - 1 - i, col });
        }
        lines.push(line);
      }
    }
    return lines;
  }

  class Game2048 {
    constructor(options = {}) {
      const size = options.size || 4;
      if (!Number.isInteger(size) || size < 2) {
        throw new RangeError('棋盘尺寸必须是不小于 2 的整数');
      }
      this.size = size;
      this.random = typeof options.random === 'function' ? options.random : Math.random;
      this.reset();
    }

    reset() {
      this.grid = createEmptyGrid(this.size);
      this.score = 0;
      this.won = false;
      this.over = false;
      this.nextId = 1;
      this.history = null;
      this._spawnTile();
      this._spawnTile();
      return this;
    }

    _spawnTile() {
      const empty = getEmptyCells(this.grid);
      if (empty.length === 0) return null;

      const cell = empty[Math.min(empty.length - 1, Math.floor(this.random() * empty.length))];
      const value = this.random() < 0.9 ? 2 : 4;
      const tile = { id: this.nextId, value };
      this.nextId += 1;
      this.grid[cell.row][cell.col] = tile;
      return { id: tile.id, value, row: cell.row, col: cell.col };
    }

    /**
     * 向指定方向移动一次。
     * transitions 供界面播放滑动动画：被合并掉的方块标记 removed，
     * 留下的方块标记 merged 并获得 valueAfter。
     */
    move(direction) {
      if (!DIRECTIONS.includes(direction)) {
        throw new TypeError('direction 必须是 left、right、up 或 down');
      }
      if (this.over) return this._unmoved(direction);

      const previous = {
        grid: cloneGrid(this.grid),
        score: this.score,
        won: this.won,
        over: this.over,
      };
      const nextGrid = createEmptyGrid(this.size);
      const transitions = [];
      let scoreDelta = 0;
      let justWon = false;

      for (const line of getLines(this.size, direction)) {
        const tiles = line
          .map((position) => ({ tile: this.grid[position.row][position.col], from: position }))
          .filter((entry) => entry.tile !== null);
        const output = [];
        let index = 0;

        while (index < tiles.length) {
          const current = tiles[index];
          const follower = tiles[index + 1];

          if (follower && follower.tile.value === current.tile.value) {
            const valueAfter = current.tile.value * 2;
            output.push({
              tile: current.tile,
              from: current.from,
              valueAfter,
              merged: true,
              absorbed: follower.tile,
              absorbedFrom: follower.from,
            });
            scoreDelta += valueAfter;
            if (valueAfter >= WINNING_VALUE) justWon = true;
            index += 2;
          } else {
            output.push({
              tile: current.tile,
              from: current.from,
              valueAfter: current.tile.value,
              merged: false,
            });
            index += 1;
          }
        }

        output.forEach((entry, targetIndex) => {
          const to = line[targetIndex];
          nextGrid[to.row][to.col] = { id: entry.tile.id, value: entry.valueAfter };
          transitions.push({
            id: entry.tile.id,
            value: entry.tile.value,
            valueAfter: entry.valueAfter,
            from: { ...entry.from },
            to: { ...to },
            merged: entry.merged,
            removed: false,
          });
          if (entry.merged) {
            transitions.push({
              id: entry.absorbed.id,
              value: entry.absorbed.value,
              valueAfter: entry.absorbed.value,
              from: { ...entry.absorbedFrom },
              to: { ...to },
              merged: false,
              removed: true,
            });
          }
        });
      }

      const movedTiles = transitions.some(
        (item) => item.removed || item.from.row !== item.to.row || item.from.col !== item.to.col,
      );
      if (!movedTiles) return this._unmoved(direction);

      this.grid = nextGrid;
      this.score += scoreDelta;
      const firstWin = justWon && !this.won;
      if (justWon) this.won = true;
      this.history = previous;
      const spawned = this._spawnTile();
      this.over = !hasAvailableMoves(this.grid);

      return {
        moved: true,
        direction,
        transitions,
        spawned,
        scoreDelta,
        justWon: firstWin,
        gameOver: this.over,
      };
    }

    _unmoved(direction) {
      return {
        moved: false,
        direction,
        transitions: [],
        spawned: null,
        scoreDelta: 0,
        justWon: false,
        gameOver: this.over,
      };
    }

    /** 仅允许撤回最近一次有效移动，撤回后该机会被消耗。 */
    undo() {
      if (!this.history) return false;
      const previous = this.history;
      this.grid = previous.grid;
      this.score = previous.score;
      this.won = previous.won;
      this.over = previous.over;
      this.history = null;
      return true;
    }

    get canUndo() {
      return this.history !== null;
    }

    get largestTile() {
      let largest = 0;
      for (const row of this.grid) {
        for (const tile of row) {
          if (tile && tile.value > largest) largest = tile.value;
        }
      }
      return largest;
    }

    getState() {
      return {
        size: this.size,
        score: this.score,
        won: this.won,
        over: this.over,
        canUndo: this.canUndo,
        largestTile: this.largestTile,
        values: getValues(this.grid),
      };
    }
  }

  return {
    Game2048,
    DIRECTIONS,
    WINNING_VALUE,
    createEmptyGrid,
    getEmptyCells,
    getValues,
    hasAvailableMoves,
  };
});
