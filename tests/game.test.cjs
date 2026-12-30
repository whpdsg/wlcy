'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Game2048, getValues, hasAvailableMoves } = require('../js/game.js');

function values(game) {
  return getValues(game.grid);
}

/** 用固定棋盘替换随机开局，便于精确验证每一条规则。 */
function makeGame(rows, random = () => 0) {
  const game = new Game2048({ random });
  let id = 1;
  game.grid = rows.map((row) => row.map((value) => (value ? { id: id++, value } : null)));
  game.score = 0;
  game.won = false;
  game.over = false;
  game.history = null;
  game.nextId = 100;
  return game;
}

function emptyBoard() {
  return Array.from({ length: 4 }, () => [0, 0, 0, 0]);
}

test('开局生成两个方块、零分，且不能撤销', () => {
  const game = new Game2048({ random: () => 0 });
  assert.deepEqual(values(game), [
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.equal(game.score, 0);
  assert.equal(game.won, false);
  assert.equal(game.over, false);
  assert.equal(game.canUndo, false);
});

test('随机序列同时控制落点与 2 / 4 的出现概率', () => {
  const sequence = [0.5, 0.95, 0, 0.2];
  let cursor = 0;
  const game = new Game2048({ random: () => sequence[cursor++] });
  // 第一块：0.5 选中第 8 个空格（第三行第一列），0.95 让它成为 4；
  // 第二块：0 选中剩余空格里的第一个（左上角），0.2 让它成为 2。
  assert.deepEqual(values(game), [
    [2, 0, 0, 0],
    [0, 0, 0, 0],
    [4, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.equal(cursor, 4);
});

test('向左移动时压缩空位、合并一次并生成一个新方块', () => {
  const game = makeGame([
    [2, 2, 2, 2],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);

  const result = game.move('left');
  assert.equal(result.moved, true);
  assert.equal(result.scoreDelta, 8);
  assert.equal(result.justWon, false);
  assert.deepEqual(result.spawned, { id: 100, value: 2, row: 0, col: 2 });
  assert.deepEqual(values(game), [
    [4, 4, 2, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.equal(game.score, 8);
  assert.equal(game.canUndo, true);
});

test('一次移动中，新合成的方块不会再次参与合并', () => {
  const game = makeGame([
    [2, 2, 4, 0],
    [4, 4, 4, 4],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);

  const result = game.move('left');
  assert.equal(result.scoreDelta, 4 + 16);
  assert.deepEqual(values(game), [
    [4, 4, 2, 0],
    [8, 8, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.equal(game.score, 20);
});

test('四个方向都能正确移动与合并', () => {
  const left = makeGame([
    [0, 2, 2, 4],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const leftResult = left.move('left');
  assert.equal(leftResult.scoreDelta, 4);
  assert.deepEqual(values(left)[0].slice(0, 3), [4, 4, 2]);

  const right = makeGame([
    [2, 2, 4, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const rightResult = right.move('right');
  assert.equal(rightResult.scoreDelta, 4);
  assert.deepEqual(values(right)[0], [2, 0, 4, 4]);

  const up = makeGame([
    [0, 2, 0, 0],
    [0, 2, 0, 0],
    [0, 4, 0, 0],
    [0, 0, 0, 0],
  ]);
  const upResult = up.move('up');
  assert.equal(upResult.scoreDelta, 4);
  assert.deepEqual(values(up).map((row) => row[1]), [4, 4, 0, 0]);
  assert.deepEqual(values(up)[0], [2, 4, 0, 0], '新方块落在按行扫描的第一个空格');

  const down = makeGame([
    [0, 2, 0, 0],
    [0, 2, 0, 0],
    [0, 4, 0, 0],
    [0, 0, 0, 0],
  ]);
  const downResult = down.move('down');
  assert.equal(downResult.scoreDelta, 4);
  assert.deepEqual(values(down).map((row) => row[1]), [0, 0, 4, 4]);
});

test('界面动画所需的滑动轨迹：留下的方块合并，被吸收的方块移除', () => {
  const game = makeGame([
    [2, 2, 2, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const result = game.move('left');

  const survivor = result.transitions.find((item) => item.id === 1);
  const absorbed = result.transitions.find((item) => item.id === 2);
  const other = result.transitions.find((item) => item.id === 3);

  assert.deepEqual(survivor, {
    id: 1,
    value: 2,
    valueAfter: 4,
    from: { row: 0, col: 0 },
    to: { row: 0, col: 0 },
    merged: true,
    removed: false,
  });
  assert.deepEqual(absorbed, {
    id: 2,
    value: 2,
    valueAfter: 2,
    from: { row: 0, col: 1 },
    to: { row: 0, col: 0 },
    merged: false,
    removed: true,
  });
  assert.deepEqual(other, {
    id: 3,
    value: 2,
    valueAfter: 2,
    from: { row: 0, col: 2 },
    to: { row: 0, col: 1 },
    merged: false,
    removed: false,
  });
});

test('无效方向不改变棋盘、分数、撤销机会，也不生成新方块', () => {
  let calls = 0;
  const game = makeGame(
    [
      [2, 4, 8, 16],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
      [0, 0, 0, 0],
    ],
    () => {
      calls += 1;
      return 0;
    },
  );
  calls = 0;
  const before = JSON.stringify(values(game));

  const result = game.move('left');
  assert.equal(result.moved, false);
  assert.equal(result.spawned, null);
  assert.equal(result.scoreDelta, 0);
  assert.equal(JSON.stringify(values(game)), before);
  assert.equal(game.score, 0);
  assert.equal(game.canUndo, false);
  assert.equal(calls, 0);
});

test('纯移动不加分，但仍然生成新方块并允许撤销', () => {
  const game = makeGame([
    [0, 0, 2, 4],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const result = game.move('left');
  assert.equal(result.moved, true);
  assert.equal(result.scoreDelta, 0);
  assert.equal(game.score, 0);
  assert.equal(game.canUndo, true);
  assert.deepEqual(values(game)[0].slice(0, 3), [2, 4, 2]);
});

test('撤销一步恢复移动前的棋盘与分数，且只能使用一次', () => {
  const game = makeGame([
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  const originalIds = game.grid[0].slice(0, 2).map((tile) => tile.id);

  game.move('left');
  assert.equal(game.score, 4);
  const spawnedId = game.nextId - 1;
  assert.equal(game.canUndo, true);
  assert.equal(game.undo(), true);

  assert.deepEqual(values(game), [
    [2, 2, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);
  assert.deepEqual(
    game.grid[0].slice(0, 2).map((tile) => tile.id),
    originalIds,
  );
  assert.equal(game.score, 0);
  assert.equal(game.canUndo, false);
  assert.equal(game.undo(), false);
  assert.ok(game.nextId > spawnedId, '撤销后不复用方块 id，避免动画节点冲突');
});

test('达成 2048 只提示一次，并可继续合并出 4096', () => {
  const game = makeGame([
    [1024, 1024, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ]);

  const first = game.move('left');
  assert.equal(first.justWon, true);
  assert.equal(first.gameOver, false);
  assert.equal(game.won, true);
  assert.equal(game.score, 2048);
  assert.equal(game.largestTile, 2048);
  assert.equal(values(game)[0][0], 2048);

  // 保留已生成的 2，再放入一对 1024：状态已标记获胜，不再重复提示。
  game.grid[0] = [
    { id: 200, value: 1024 },
    { id: 201, value: 1024 },
    null,
    null,
  ];
  const second = game.move('left');
  assert.equal(second.justWon, false);
  assert.equal(game.score, 4096);

  game.grid[0] = [
    { id: 300, value: 2048 },
    { id: 301, value: 2048 },
    null,
    null,
  ];
  const third = game.move('left');
  assert.equal(third.justWon, false);
  assert.equal(third.scoreDelta, 4096);
  assert.equal(values(game)[0][0], 4096);
});

test('棋盘填满且没有相邻同值方块时，生成新方块后准确判定结束', () => {
  const checkerboard = [
    [2, 4, 2, 4],
    [4, 2, 4, 2],
    [2, 4, 2, 4],
    [4, 2, 4, 2],
  ];
  assert.equal(hasAvailableMoves(checkerboard.map((row) => row.map((value) => ({ value })))), false);
  assert.equal(
    hasAvailableMoves([
      [{ value: 2 }, { value: 2 }, { value: 4 }, { value: 8 }],
      [null, null, null, null],
      [null, null, null, null],
      [null, null, null, null],
    ]),
    true,
  );

  let roll = 0;
  const game = makeGame(
    [
      [0, 2, 4, 2],
      [4, 2, 4, 2],
      [2, 4, 2, 4],
      [4, 2, 4, 2],
    ],
    () => (roll++ === 0 ? 0 : 0.95),
  );

  const result = game.move('left');
  assert.equal(result.moved, true);
  assert.equal(result.gameOver, true);
  assert.deepEqual(result.spawned, { id: 100, value: 4, row: 0, col: 3 });
  assert.equal(game.over, true);
  assert.deepEqual(values(game), checkerboard);

  const afterOver = game.move('right');
  assert.equal(afterOver.moved, false);
  assert.equal(afterOver.gameOver, true);
});

test('方向非法时抛出错误，自定义棋盘尺寸可用', () => {
  const game = new Game2048({ size: 3, random: () => 0 });
  assert.equal(game.size, 3);
  assert.equal(game.grid.length, 3);
  assert.equal(game.grid.flat().filter(Boolean).length, 2);
  assert.throws(() => game.move('diagonal'), /direction/);
  assert.throws(() => new Game2048({ size: 1 }), /棋盘尺寸/);
});
