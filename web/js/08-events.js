'use strict';
// 本文件按「// ==== 区块：名字 ====」分段：先 grep "区块：" 拿到目录，再只读那一段。
// 1700 多行的 bindEvents，别通读。
function bindEvents() {
    // ==== 区块：编辑页基础（模式 / 名称 / 配方纸 / 中心格 / 数量） ====
    $('mode').addEventListener('change', function () {
        changeMode(this.value);
    });
    $('name').addEventListener('input', function () {
        state.nameAuto = false;
        if (state.raw) {
            state.raw.name = this.value.trim();
            updateJson();
            return;
        }
        if (isLootMode()) {
            lootEdit.name = this.value.trim();
            $('lootWhere').textContent = '存到 ' + 战利品位置();
            updateJson();
            return;
        }
        state.data.name = this.value.trim();
        updateJson();
    });
    $('formulaOn').addEventListener('change', function () {
        state.data.formulaOn = this.checked;
        if (this.checked && !(state.data.formula || '').trim()) {
            var seed = (state.data.name || 'recipe').replace(/[^a-z0-9_./-]/g, '_');
            state.data.formula = 'cuihom:' + seed;
        }
        renderAll();
        if (this.checked) {
            $('formula').focus();
            $('formula').select();
        }
    });
    $('formula').addEventListener('input', function () {
        state.data.formula = this.value.trim();
        updateJson();
    });
    $('inherit').addEventListener('change', function () {
        state.data.center.inherit = this.checked;
        updateJson();
    });
    $('consume').addEventListener('change', function () {
        state.data.center.consume = this.checked;
        updateJson();
    });
    $('centerCount').addEventListener('input', function () {
        state.data.center.count = Math.max(1, Math.min(64, parseInt(this.value, 10) || 1));
        updateJson();
    });
    // ==== 区块：编辑区点选 + 滚轮 ====
    $('viewEdit').addEventListener('click', function (event) {
        // 右边那几块自己的点击，不算「点了编辑区空白」，否则一点快捷栏就把连放关了
        if (event.target.closest('.quick-bar, #pickTools, #itemList, #search')) {
            return;
        }
        var 命中 = 点击命中(event.target);
        if (!命中) {
            // 点编辑区的空白 = 收手：连放开着就先关掉，免得手一滑又刷一片
            if (state.brushMode) {
                关连放();
            }
            return;
        }
        var kind = 命中.kind;
        var index = 命中.index;
        焦点.区 = '格子';
        var 小框 = event.target.closest('.strip i[data-alt]');
        if (小框 && 小框.getAttribute('data-alt') !== 'add') {
            var 号 = parseInt(小框.getAttribute('data-alt'), 10);
            if (要删点击(event)) {
                // 只删按到的这一种，别把整格端了（Shift 按住时的 mousedown 也走这儿）
                if (连清子项(event.target, { kind: kind, index: index }, true)) {
                    state.刷脏 = false;     // 单击不是扫，当场就画
                    renderAll();
                    updateJson();
                }
                return;
            }
            var 选中 = 选物品项(kind, index, 号);
            if (选中) {
                $('banner').textContent = '选中：' + displayName(选中);
            }
            return;
        }
        if (放置选品(kind, index, event)) {
            return;
        }
        if (要删点击(event)) {
            if (cellFilled(kind, index)) {
                clearTarget(kind, index);
                renderAll();
                $('banner').textContent = kind === 'shapeless'
                    ? '已删掉这一份材料' : '已清空：' + 位置名(kind, index);
            } else {
                selectTarget(kind, index);
            }
            return;
        }
        selectTarget(kind, index);
    });
    $('viewEdit').addEventListener('wheel', function (event) {
        var 命中 = 点击命中(event.target);
        if (!命中) {
            return;
        }
        if (调数量(命中.kind, 命中.index,
            event.deltaY < 0 ? 1 : -1, event.shiftKey ? 10 : 1)) {
            event.preventDefault();
        }
    }, { passive: false });
    $('outputExtra').addEventListener('input', function (event) {
        var sel = state.data.sel;
        var out = sel.kind === 'out' ? state.data.outputs[sel.index] : null;
        if (!out) {
            return;
        }
        if (event.target.id === 'outCount') {
            out.count = Math.max(1, Math.min(64, parseInt(event.target.value, 10) || 1));
            renderOutputs();
            updateJson();
        } else if (event.target.id === 'outNbt') {
            out.nbt = event.target.value;
            updateJson();
        }
    });
    // 产物是配方纸时，里面也有一个「这张纸对应哪条配方」的按钮（跟战利品那条同一套弹层）
    $('outputExtra').addEventListener('click', function (event) {
        var 钮 = event.target.closest('[data-field="outFormulaPick"]');
        if (!钮 || isLootMode()) {
            return;
        }
        var 号 = parseInt(钮.getAttribute('data-index'), 10);
        var out = state.data.outputs[号];
        if (!out) {
            return;
        }
        开配方弹层(钮, LootCore.读配方卡(out.nbt || ''), function (值) {
            var 选中 = null;
            配方纸选项们().forEach(function (选项) {
                if (选项.value === 值) {
                    选中 = 选项;
                }
            });
            out.nbt = 选中 ? LootCore.配方卡标签(选中.value, 选中.产物) : '';
            renderOutputExtra();
            updateJson();
            $('banner').textContent = 选中 ? '这张配方纸对应：' + 选中.屏
                : '这张卡没绑配方，工匠台里认不出';
        });
    });
    // 产物是附魔书：同一个附魔弹层，写完塞进 outputs[i].nbt
    $('outputExtra').addEventListener('click', function (event) {
        var 钮 = event.target.closest('[data-field="enchOpenOut"]');
        if (!钮 || isLootMode()) {
            return;
        }
        var 号 = parseInt(钮.getAttribute('data-index'), 10);
        var out = state.data.outputs[号];
        if (!out) {
            return;
        }
        开附魔弹层(钮, function (表) {
            out.nbt = 附魔标签(out.id, 表);
            renderOutputExtra();
            updateJson();
            $('banner').textContent = '产品 nbt：' + 表.map(function (e) {
                return (e.名 || displayName(e.id)) + ' ' + e.lvl;
            }).join('、');
        });
    });
    $('outputExtra').addEventListener('change', function (event) {
        if (event.target.id === 'outNbt') {
            renderOutputExtra();
        }
    });
    $('advSave').addEventListener('click', function (event) {
        保存进度(!event.shiftKey);
    });
    $('advJsonToggle').addEventListener('change', function () {
        进度.显json = this.checked;
        renderAdv(core.build(state.data).json);
    });
    // ==== 区块：候选小窗 ====
    $('candList').addEventListener('pointerdown', function (event) {
        var 叉 = event.target.closest('[data-del]');
        if (!叉) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        删候选(parseInt(叉.getAttribute('data-del'), 10));
    });
    $('candList').addEventListener('click', function (event) {
        var row = event.target.closest('.cand-row');
        var sel = 候选目标();
        if (!row || !sel || !document.contains(row)) {
            return;
        }
        焦点.区 = '候选';
        var i = parseInt(row.getAttribute('data-alt'), 10);
        if (要删点击(event) || event.target.closest('[data-del]')) {
            删候选(i);
            return;
        }
        if (sel.kind === 'g') {
            泛用.选中 = sel.index;
            泛用.子选 = i;
            画泛用();
            renderCand();
            var 那件 = 泛用格们()[sel.index].子[i];
            $('banner').textContent = '选中这一种：' +
                (那件.类型 === '标签' ? '标签 #' + 那件.id : 那件.id) +
                '（点右边物品换掉它，× 删掉）';
            return;
        }
        if (event.target.closest('.cand-nbt')) {
            state.选中项 = { kind: sel.kind, index: sel.index, alt: i };
            Array.prototype.forEach.call(
                $('candList').querySelectorAll('.cand-row'), function (行) {
                    行.classList.toggle('sel', 行 === row);
                });
            标记选中项();
            return;
        }
        选物品项(sel.kind, sel.index, i);
        var cell = cellAt(sel.kind, sel.index);
        if (cell && cell.items) {
            $('banner').textContent = '选中候选：' + displayName(cell.items[i]);
        }
    });
    $('candAdd').addEventListener('click', function () {
        var sel = 候选目标();
        if (!sel) {
            return;
        }
        if (!state.选品) {
            $('banner').textContent = '先在右边点一件物品，或者直接拖到这块里';
            return;
        }
        var id = state.选品;
        state.选品 = null;
        if (sel.kind === 'g') {
            泛用加选中(sel.index, id);
            renderPicker();
            renderTools();
            return;
        }
        state.data.sel = { kind: sel.kind, index: sel.index };
        assign(id, true);
        renderPicker();
        renderTools();
        $('banner').textContent = '已加进候选：' + displayName(id);
    });
    $('candList').addEventListener('input', function (event) {
        var 框 = event.target.closest('.cand-nbt');
        var sel = 候选目标();
        if (!框 || !sel) {
            return;
        }
        var i = parseInt(框.getAttribute('data-nbt'), 10);
        var cell = cellAt(sel.kind, sel.index);
        if (!cell || !cell.items || !cell.items[i]) {
            return;
        }
        cell.items[i] = core.拼物品(core.拆物品(cell.items[i]).id, 框.value);
        updateJson();
    });
    $('pickChipClear').addEventListener('click', function (event) {
        event.stopPropagation();
        关模式();
        $('banner').textContent = '已取消';
    });
    $('helpToggle').addEventListener('click', function () {
        var list = $('helpList');
        list.hidden = !list.hidden;
        this.textContent = list.hidden ? '▸ 怎么用？' : '▾ 怎么用？';
    });
    // ==== 区块：右键菜单 / 库菜单 / 反查窗口 ====
    document.addEventListener('contextmenu', function (event) {
        event.preventDefault();
        var 反查行 = event.target.closest('#sniffBody .sniff-row');
        if (反查行) {
            开嗅探菜单(event, 反查行);
            return;
        }
        var 泛用格 = event.target.closest('#genericBody [data-gslot]');
        if (泛用.开 && state.raw && 泛用格) {
            关闭菜单();
            关闭预览菜单();
            开泛用菜单(event, Number(泛用格.getAttribute('data-gslot')));
            return;
        }
        var 目 = 菜单目标(event.target);
        if (!目) {
            关闭菜单();
            关闭预览菜单();
            return;
        }
        if (目.来源 === '预览') {
            state.预览物品 = { id: 目.id };
            开预览菜单(event, 目);
            return;
        }
        开物品菜单(event, 目);
    });
    $('libCopyItem').addEventListener('click', 库复制物品);
    $('libPasteItem').addEventListener('click', 库粘贴物品);
    $('libSniff').addEventListener('mouseenter', 摆库反查子菜单);
    $('libMenu').addEventListener('mouseleave', function () {
        $('libSniffSub').hidden = true;
    });
    $('libSniffSub').addEventListener('click', function (event) {
        var 行 = event.target.closest('[data-libsniff]');
        if (!行) {
            return;
        }
        库反查(行.getAttribute('data-libsniff'));
    });
    $('menuDelete').addEventListener('pointerdown', 按住删除开始);
    window.addEventListener('pointerup', 按住删除结束);
    window.addEventListener('pointercancel', 按住删除结束);
    $('menuBrush').addEventListener('click', 菜单开连放);
    $('menuAlt').addEventListener('click', 菜单开候选);
    $('menuCopy').addEventListener('click', 菜单复制);
    $('menuPaste').addEventListener('click', 菜单粘贴);
    $('menuSniff').addEventListener('mouseenter', 摆反查子菜单);
    $('itemMenu').addEventListener('mouseleave', function () {
        $('sniffSub').hidden = true;
    });
    $('sniffSub').addEventListener('click', function (event) {
        var 行 = event.target.closest('[data-sniff]');
        if (!行) {
            return;
        }
        嗅探这件(行.getAttribute('data-sniff'));
    });
    $('sniffClose').addEventListener('click', 关闭嗅探);
    $('sniffHead').addEventListener('pointerdown', 反查按住);
    window.addEventListener('pointermove', 反查拖动);
    window.addEventListener('pointerup', 反查松开);
    window.addEventListener('pointercancel', 反查松开);
    // 点反查的一行 = 在库里打开它，面板留着（玩家常要连着看好几条）；
    // 只有按住 Shift 点才顺手把面板关掉。
    $('sniffBody').addEventListener('click', function (event) {
        var row = event.target.closest('.sniff-row');
        if (!row) {
            return;
        }
        打开嗅探结果(row);
        if (event.shiftKey) {
            关闭嗅探();
        }
    });
    按住才做($('sniffLoad'), function () { return 500; }, function () {
        嗅探载入编辑();
        关闭嗅探菜单();
    });
    $('sniffCopy').addEventListener('click', function () {
        关闭嗅探菜单();
        // 复制的是「正在查的那件物品」，不是这条配方 / 战利品表的 id：
        // 复制完回编辑页 Ctrl+V 就能贴进格子，跟库里右键「复制物品」一个用法。
        复制预览物品({ id: 反查.物品 });
    });
    $('sniffMenuExtra').addEventListener('click', function (event) {
        var 格 = event.target.closest('[data-sniffmenu]');
        var 行 = 嗅探菜单.行;
        if (!格 || !行) {
            return;
        }
        var 项 = 嗅探菜单项[Number(格.getAttribute('data-sniffmenu'))];
        关闭嗅探菜单();
        if (项) {
            项.做(行);
        }
    });
    document.addEventListener('pointerdown', function (event) {
        if ($('sniffMenu').hidden || !event.target || !event.target.closest) {
            return;
        }
        if (event.target.closest('#sniffMenu')) {
            return;
        }
        关闭嗅探菜单();
    });
    $('menuCount').addEventListener('input', function () {
        var 目 = 菜单.目标;
        var 数 = 当前数量(目);
        if (!数) {
            return;
        }
        数.设(Math.max(1, Math.min(64, parseInt(this.value, 10) || 1)));
        if (目.来源 === '掉落') {
            renderLootEdit();
            updateJson();
        } else {
            renderAll();
        }
    });
    // 附魔弹层：点外面、Esc、窗口变了都关
    document.addEventListener('pointerdown', function (event) {
        var 层 = document.getElementById('enchPop');
        if (!层 || 层.hidden || !event.target || !event.target.closest) {
            return;
        }
        if (event.target.closest('#enchPop') ||
            event.target.closest('[data-field="enchOpen"]') ||
            event.target.closest('[data-field="enchOpenOut"]')) {
            return;
        }
        关附魔弹层();
    }, true);
    // 配方纸弹层：点外面、按 Esc、窗口变了都关
    document.addEventListener('pointerdown', function (event) {
        var 层 = document.getElementById('formulaPop');
        if (!层 || 层.hidden || !event.target || !event.target.closest) {
            return;
        }
        if (event.target.closest('#formulaPop') ||
            event.target.closest('[data-field="lootFormulaPick"]') ||
            event.target.closest('[data-field="outFormulaPick"]')) {
            return;
        }
        关配方弹层();
    }, true);
    window.addEventListener('keydown', function (event) {
        if (event.key === 'Escape') {
            关配方弹层();
            关附魔弹层();
            关地图弹层();
            关nbt菜单();
            关快槽菜单();
        }
    });
    window.addEventListener('resize', function () {
        关配方弹层();
        关附魔弹层();
        关地图弹层();
    });
    window.addEventListener('scroll', function (event) {
        var 目标 = event.target;
        if (目标 && (目标.id === 'formulaPop' || 目标.id === 'enchPop' || 目标.id === 'mapPop')) {
            return;
        }
        关配方弹层();
        关地图弹层();
    }, true);
    document.addEventListener('mousedown', function (event) {
        if (!event.target.closest('#itemMenu')) {
            关闭菜单();
        }
        if (!event.target.closest('#libMenu')) {
            关闭预览菜单();
        }
        if (!event.target.closest('#gMenu')) {
            关泛用菜单();
        }
        if (!event.target.closest('#nbtMenu')) {
            关nbt菜单();
        }
        if (!event.target.closest('#qbMenu')) {
            关快槽菜单();
        }
    }, true);
    // 光有 mousedown 不够：有些控件把 mousedown 吞掉了，菜单就赖在屏幕上（右键菜单尤其明显）
    document.addEventListener('pointerdown', function (event) {
        if (!event.target || !event.target.closest) {
            return;
        }
        if (!event.target.closest('#itemMenu')) {
            关闭菜单();
        }
        if (!event.target.closest('#libMenu')) {
            关闭预览菜单();
        }
        if (!event.target.closest('#gMenu')) {
            关泛用菜单();
        }
        if (!event.target.closest('#nbtMenu')) {
            关nbt菜单();
        }
        if (!event.target.closest('#qbMenu')) {
            关快槽菜单();
        }
    }, true);
    window.addEventListener('resize', function () {
        关闭菜单();
        关闭预览菜单();
        关泛用菜单();
    });
    window.addEventListener('scroll', function (event) {
        var 目标 = event.target;
        if (目标 && 目标.closest && 目标.closest('#sniffPanel, #itemMenu, #libMenu, #gMenu')) {
            return;
        }
        关闭菜单();
        关闭预览菜单();
        关泛用菜单();
    }, true);
    document.addEventListener('auxclick', function (event) {
        if (event.button !== 1) {
            return;
        }
        event.preventDefault();
        // 中键只有一个意思：开着连放就关掉，没开才拿点到的物品开；点哪儿、点的是不是同一件都一样
        if (state.brushMode) {
            关连放();
            return;
        }
        var 掉落行 = event.target.closest('.loot-row[data-entry]');
        if (掉落行 && isLootMode() && lootEdit.model) {
            var 池节点 = 掉落行.closest('.loot-pool');
            var 池 = 池节点 ? lootEdit.model.pools[parseInt(池节点.getAttribute('data-pool'), 10)] : null;
            var 条目 = 池 ? 池.entries[parseInt(掉落行.getAttribute('data-entry'), 10)] : null;
            if (条目 && 条目.name) {
                中键取名字(条目.name, event);
                return;
            }
        }
        var holder = event.target.closest('.slot[data-kind]');
        if (holder) {
            中键取物(holder, event);
            return;
        }
        var 列表物 = event.target.closest('#itemList .item');
        if (列表物) {
            中键取名字(列表物.getAttribute('data-id'));
        }
    });
    // 连放拖动：按住左键从一格滑到另一格，滑过的格子/掉落一路填上；
    // 按着 Shift 滑就是连着清——清不要求先开连放，随时都能按住 Shift 扫。
    // 连放 / 连清的落手：按到哪儿算哪儿。按在摊开的那一排小图标上（修理台目标那种
    // 一格好几种候选）只管那一种，别连带整格清；按在格子里还是整格。
    function 刷过(节点, 清) {
        var 落点 = 连放落点(节点);
        if (!落点) {
            return false;
        }
        if (清 && 节点 && 节点.closest) {
            var 格框 = 节点.closest('.slot, .flat-sec');
            // 摊开成一排的格子（修理台目标那种一格好几种候选）：Shift 只删刷到的那一种。
            // 起手就在这种格子里时，这一格整趟都不整格清——不然删掉一种、剩下的越刷越少，
            // 一下就整格端了。
            if ((格框 && 格框.querySelector('.strip i[data-alt]')) ||
                    state.刷起格 === 落点键(落点, true)) {
                连清子项(节点, 落点, true);
                return true;
            }
        }
        return 连放涂一处(落点, 清);
    }
    document.addEventListener('mousedown', function (event) {
        state.刷点过 = false;
        if (event.button !== 0) {
            return;
        }
        if (!event.shiftKey && (!state.brushMode || !state.brush)) {
            return;
        }
        var 落点 = 连放落点(event.target);
        if (!落点) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        state.刷按住 = true;
        state.刷上一格 = null;
        state.刷起格 = null;
        if (event.shiftKey) {
            var 起格框 = event.target.closest('.slot, .flat-sec');
            if (起格框 && 起格框.querySelector('.strip i[data-alt]')) {
                state.刷起格 = 落点键(落点, true);
            }
        }
        state.刷点过 = 刷过(event.target, event.shiftKey);
    }, true);
    document.addEventListener('mousemove', function (event) {
        if (!state.刷按住) {
            return;
        }
        if (event.buttons !== undefined && (event.buttons & 1) === 0) {
            刷收尾();
            return;
        }
        event.preventDefault();
        刷过(document.elementFromPoint(event.clientX, event.clientY), event.shiftKey);
    }, true);
    document.addEventListener('mouseup', 刷收尾, true);
    // 拖到窗口外面松手时 mouseup 收不到，失焦就把刷子收起来
    window.addEventListener('blur', 刷收尾);
    // 按住那一下的 click 已经由拖动处理过了，吞掉，免得再放一次
    document.addEventListener('click', function (event) {
        if (!state.刷点过) {
            return;
        }
        state.刷点过 = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);
    // 拖动：按下认来源（右边列表的物品 / 槽 / 泛用格 / 战利品条目），移过 5px 才算开始拖，
    // 松手落到指到的地方。全走 pointer 事件，绝不起原生 HTML5 拖放（认来源在 06-dnd.js 的 拖搬起）。
    document.addEventListener('pointerdown', function (event) {
        拖搬吞点击 = false;
        var 记 = 拖搬起(event);
        if (!记) {
            return;
        }
        event.preventDefault();     // 别让浏览器起原生拖放 / 选字
        记.起x = event.clientX;
        记.起y = event.clientY;
        记.动 = false;
        拖搬 = 记;
    }, true);
    document.addEventListener('pointermove', function (event) {
        if (!拖搬) {
            return;
        }
        if (!拖搬.动) {
            if (Math.abs(event.clientX - 拖搬.起x) + Math.abs(event.clientY - 拖搬.起y) < 5) {
                return;
            }
            拖搬.动 = true;
            开搬影(拖搬);
            document.body.classList.add('moving-item');
        }
        event.preventDefault();
        移搬影(event.clientX, event.clientY);
        var 底下 = document.elementFromPoint(event.clientX, event.clientY);
        if (拖搬.整行) {
            亮落行(底下);        // 拖整行：亮的是要换过去的那一行
        } else {
            换拖搬亮(高亮落点(底下));
        }
    }, true);
    document.addEventListener('pointerup', function (event) {
        if (!拖搬) {
            return;
        }
        // 从右边列表拖到候选小窗 = 往里再加一种
        if (拖搬.物品 && 拖搬.动) {
            var 落点 = document.elementFromPoint(event.clientX, event.clientY);
            if (落点 && 落点.closest && 落点.closest('#candPop') && 候选目标()) {
                加进候选(拖搬.物品);
                结束搬(null, true);
                return;
            }
        }
        结束搬(event, false);
    }, true);
    document.addEventListener('pointercancel', function () {
        结束搬(null, true);
    }, true);
    window.addEventListener('blur', function () {
        结束搬(null, true);
    });
    // 拖着的那一下的 click 吞掉，免得松手后又按点选处理一次
    document.addEventListener('click', function (event) {
        if (!拖搬吞点击) {
            return;
        }
        拖搬吞点击 = false;
        event.preventDefault();
        event.stopPropagation();
    }, true);
    document.addEventListener('mousedown', function (event) {
        if (event.button === 1) {
            event.preventDefault();
        }
    });
    document.addEventListener('mousedown', function (event) {
        if (!event.shiftKey || event.button !== 0) {
            return;
        }
        if (!event.target.closest || !event.target.closest(
            '.slot, .cand-row, .flat-sec, .loot-row, .loot-kid-line, ' +
            '#itemList .item, .recipe-row, .loot-pool-head')) {
            return;
        }
        event.preventDefault();
    });
    // ==== 区块：物品库（搜索 / 筛选 / 点选 / 拖出） ====
    $('search').addEventListener('input', function () {
        state.filter.text = this.value;
        renderPicker();
    });
    $('chips').addEventListener('click', function (event) {
        if (event.target.closest('[data-chip-more]')) {
            模组片收起 = !模组片收起;
            renderChips();
            return;
        }
        var button = event.target.closest('button[data-ns]');
        if (!button) {
            return;
        }
        state.filter.ns = button.getAttribute('data-ns');
        renderChips();
        renderPicker();
    });
    $('itemList').addEventListener('click', function (event) {
        var row = event.target.closest('.item');
        if (!row) {
            return;
        }
        var id = row.getAttribute('data-id');
        if (泛用.开 && state.raw) {
            // 多选格的候选窗开着：点物品 = 往这一组再加一种（跟正常候选一样）
            if (state.cand && state.cand.kind === 'g') {
                泛用加选中(state.cand.index, id);
                return;
            }
            if (event.shiftKey) {
                泛用快速放入(id);
            } else {
                选物品(id);
            }
            return;
        }
        if (event.shiftKey) {
            快速放入(id);
            return;
        }
        if (state.brushMode) {
            state.brush = id;
            state.选品 = null;
            renderTools();
            $('banner').textContent = '连放：' + displayName(id) + '，点格子 / 产物 / 材料行就填它';
            return;
        }
        选物品(id);
    });
    // 页面里任何地方都不许起原生 HTML5 拖放：WebView2 一起拖放就要开系统拖放会话，
    // 松手后整页要等它收尾（能愣好几秒）。拖动全走 06-dnd.js 那套指针事件；
    // 资源管理器往里拖文件不受影响——那是外部拖入，根本没有 dragstart。
    document.addEventListener('dragstart', function (event) {
        event.preventDefault();
    }, true);
    // 快捷栏：点一下拿着用；Shift 点 = 放进选中格；中键 = 直接连放；
    // 右键按住 0.5 秒 = 清掉那格；每行右端的 × 按住 0.5 秒（或 Shift 点）= 删整行
    $('qbSlots').addEventListener('click', function (event) {
        var 叉 = event.target.closest('.qb-rowdel[data-qbrow]');
        if (叉) {
            event.stopPropagation();
            if (event.shiftKey) {
                删快捷栏行(parseInt(叉.getAttribute('data-qbrow'), 10));
            } else {
                $('banner').textContent = '按住 0.5 秒，或者按住 Shift 点，才删得掉这一行';
            }
            return;
        }
        var 槽 = event.target.closest('.qb-slot[data-qb]');
        if (!槽) {
            return;
        }
        event.stopPropagation();   // 别让编辑区把「点了空白」当成收手，把连放关了
        点快槽(parseInt(槽.getAttribute('data-qb'), 10), event);
    });
    $('qbSlots').addEventListener('contextmenu', function (event) {
        var 槽 = event.target.closest('.qb-slot[data-qb]');
        if (!槽) {
            if (event.target.closest('.qb-rowdel')) {
                event.preventDefault();
            }
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        var 号 = parseInt(槽.getAttribute('data-qb'), 10);
        // Shift + 右键 = 直接删这一格；光右键 = 弹个小菜单（清这格 / 删这行）
        if (event.shiftKey) {
            清快槽(号);
            return;
        }
        开快槽菜单(号, event);
    });
    // 菜单里的点击不能冒到外面：#viewEdit 的「点空白就收手」会把刚开的连放关掉
    $('qbMenu').addEventListener('pointerdown', function (event) {
        event.stopPropagation();
    });
    $('qbMenu').addEventListener('click', function (event) {
        event.stopPropagation();
        var 查 = event.target.closest('[data-qbsniff]');
        if (查) {
            var 号查 = 快槽菜单.号;
            var 模 = 查.getAttribute('data-qbsniff');
            var 点 = 快槽菜单.点;
            var 物 = 号查 ? 快捷栏.槽[号查 - 1] : '';
            关快槽菜单();
            if (物) {
                打开嗅探(core.拆物品(物).id, 模, { x: 点.x, y: 点.y });
            }
            return;
        }
        var 行 = event.target.closest('[data-qbdo]');
        if (!行) {
            return;
        }
        var 动作 = 行.getAttribute('data-qbdo');
        var 号 = 快槽菜单.号;
        if (!号) {
            return;
        }
        var 每 = 每行格数();
        var 行号 = Math.floor((号 - 1) / 每) + 1;
        var 现在 = 快捷栏.槽[号 - 1];
        关快槽菜单();
        if (动作 === 'clear') {
            清快槽(号);
        } else if (动作 === 'rowdel') {
            删快捷栏行(行号);
        } else if (动作 === 'copy') {
            if (!现在) {
                $('banner').textContent = '这一格是空的，没东西可复制';
            } else {
                state.剪贴 = { id: core.拆物品(现在).id, 名: displayName(现在), 数量: 1 };
                $('banner').textContent = '复制了：' + displayName(现在) + '，去编辑页 Ctrl+V 贴进格子';
            }
        } else if (动作 === 'paste') {
            if (!state.剪贴 || !state.剪贴.id) {
                $('banner').textContent = '还没复制东西：先在库里右键「复制物品」或 Ctrl+C';
            } else {
                快槽存(号, state.剪贴.id);
                $('banner').textContent = '第 ' + 号 + ' 格换成：' + displayName(state.剪贴.id);
            }
        } else if (动作 === 'brush') {
            if (!现在) {
                $('banner').textContent = '这一格是空的：先放个物品再拿去连放';
            } else {
                state.brushMode = true;
                state.brush = 现在;
                state.选品 = null;
                renderTools();
                渲染快捷栏();
                $('banner').textContent = '连放刷子：' + displayName(现在) + '，点格子 / 点快捷栏空格都能涂';
            }
        }
    });
    var 快槽按住 = { 钮: null, 定时: 0 };
    function 松快槽按住() {
        if (快槽按住.定时) {
            clearTimeout(快槽按住.定时);
            快槽按住.定时 = 0;
        }
        if (快槽按住.钮) {
            快槽按住.钮.classList.remove('holding');
        }
        快槽按住.钮 = null;
    }
    $('qbSlots').addEventListener('pointerdown', function (event) {
        if (event.button !== 2) {
            return;
        }
        var 槽 = event.target.closest('.qb-slot[data-qb]');
        if (!槽) {
            return;
        }
        event.preventDefault();
        快槽按住.钮 = 槽;
        槽.classList.add('holding');
        var 号 = parseInt(槽.getAttribute('data-qb'), 10);
        快槽按住.定时 = setTimeout(function () {
            快槽按住.定时 = 0;
            松快槽按住();
            清快槽(号);
        }, 500);
    });
    window.addEventListener('pointerup', 松快槽按住);
    window.addEventListener('pointercancel', 松快槽按住);
    $('qbSlots').addEventListener('auxclick', function (event) {
        if (event.button !== 1) {
            return;
        }
        var 槽 = event.target.closest('.qb-slot[data-qb]');
        if (!槽) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        中键快槽(parseInt(槽.getAttribute('data-qb'), 10));
    });
    $('qbSlots').addEventListener('mousedown', function (event) {
        if (event.button === 1) {
            event.preventDefault();     // 别让中键触发自动滚动
        }
        event.stopPropagation();
    });
    // 每行右边那个 ×：按住 0.5 秒删整行，Shift 点也删（单击只提示）
    var 行删按住 = { 钮: null, 定时: 0 };
    function 松行删按住() {
        if (行删按住.定时) {
            clearTimeout(行删按住.定时);
            行删按住.定时 = 0;
        }
        if (行删按住.钮) {
            行删按住.钮.classList.remove('holding');
        }
        行删按住.钮 = null;
    }
    $('qbSlots').addEventListener('pointerdown', function (event) {
        var 叉 = event.target.closest('.qb-rowdel[data-qbrow]');
        if (!叉) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        行删按住.钮 = 叉;
        叉.classList.add('holding');
        var 行 = parseInt(叉.getAttribute('data-qbrow'), 10);
        行删按住.定时 = setTimeout(function () {
            行删按住.定时 = 0;
            松行删按住();
            删快捷栏行(行);
        }, 500);
    });
    window.addEventListener('pointerup', 松行删按住);
    window.addEventListener('pointercancel', 松行删按住);
    // 折叠三角 + 加行按钮
    $('qbFold').addEventListener('click', function (event) {
        event.stopPropagation();
        折快捷栏();
    });
    $('qbRowAdd').addEventListener('click', function (event) {
        event.stopPropagation();
        改快捷栏行数(1);
    });
    $('candClose').addEventListener('click', function () {
        关候选();
    });
    $('brushMode').addEventListener('click', function () {
        state.brushMode = !state.brushMode;
        if (!state.brushMode) {
            state.brush = null;
        } else if (!state.brush && state.选品) {
            state.brush = state.选品;
            state.选品 = null;
        }
        renderPicker();
        renderTools();
        if (state.brushMode && !state.brush) {
            $('banner').textContent = '连放：开着呢，点一件物品当刷子（中键点物品也行）';
        }
    });
    // 按 Shift 也退出连放（在输入框里按 Shift 是打字，不算）。
    // 连清不依赖连放，所以退出来之后 Shift 拖动照样能扫着清。
    document.addEventListener('keydown', function (event) {
        if (event.key !== 'Shift' || !state.brushMode) {
            return;
        }
        var 当前 = document.activeElement;
        if (当前 && 当前.closest && 当前.closest('input, textarea, select, [contenteditable="true"]')) {
            return;
        }
        关连放();
    });
    // ==== 区块：页签 + 工作区（加文件 / 移除 / 重新扫描） ====
    $('tabEdit').addEventListener('click', goEditTab);
    $('tabBrowse').addEventListener('click', function () {
        关候选();
        $('viewEdit').hidden = true;
        $('viewBrowse').hidden = false;
        $('viewLoot').hidden = true;
        $('tabBrowse').classList.add('primary');
        $('tabEdit').classList.remove('primary');
        $('tabLoot').classList.remove('primary');
    });
    $('tabLoot').addEventListener('click', function () {
        关候选();
        $('viewEdit').hidden = true;
        $('viewBrowse').hidden = true;
        $('viewLoot').hidden = false;
        $('tabLoot').classList.add('primary');
        $('tabEdit').classList.remove('primary');
        $('tabBrowse').classList.remove('primary');
        renderLootChips();
        if (!loot.loaded) {
            loadLoot(false);
        }
    });
    $('reload').addEventListener('click', function () {
        $('stats').textContent = '正在重新读物品表…';
        rescan().then(function (好了) {
            var 话 = 好了 ? '扫描完成：' + ($('wsStats').textContent || '没有工作区')
                : $('banner').textContent;
            return loadItems(true).then(function () {
                renderAll();
                renderPicker();
                renderRecipeList();
                renderChips();
                $('banner').textContent = 话;
            });
        });
    });
    $('emptyPick').addEventListener('click', function () { 开加文件(this); });
    $('pickWorkspace').addEventListener('click', function () {
        if ($('addMenu').hidden) {
            开加文件(this);
        } else {
            关加文件();
        }
    });
    $('addFileBtn').addEventListener('click', function () {
        关加文件();
        pickFolder('jar');
    });
    $('addFolderBtn').addEventListener('click', function () {
        关加文件();
        pickFolder('auto');
    });
    document.addEventListener('pointerdown', function (event) {
        // 点浮层和触发它的按钮之外就收起来
        if ($('addMenu').hidden || !event.target || !event.target.closest) {
            return;
        }
        if (event.target.closest('#addMenu') || event.target.closest('#pickWorkspace') ||
                event.target.closest('#emptyPick')) {
            return;
        }
        关加文件();
    });
    $('wsMore').addEventListener('click', function () {
        工作区收起 = !工作区收起;
        画工作区(state.workspaces || []);
    });
    按住才做($('clearWorkspaces'), function () { return 1000; }, function () {
        postJson('/api/workspace/clear', {}).then(function (result) {
            if (result.status !== 200) {
                $('banner').textContent = '清不掉：' + (result.data.error || result.status);
                return;
            }
            工作区收起 = true;
            applyWorkspace(result.data.state);
            return Promise.all([loadItems(true), 刷新两个库()]).then(renderPicker);
        }).then(function () {
            $('banner').textContent = '工作区都摘掉了（文件没删），点「＋ 加文件 / jar」选新的';
        }).catch(function (error) {
            $('banner').textContent = '清不掉：' + error.message;
        });
    });
    $('jarClear').addEventListener('click', function () {
        postJson('/api/clear-version', {}).then(function (result) {
            if (result.status !== 200) {
                $('banner').textContent = '清不掉：' + (result.data.error || result.status);
                return;
            }
            applyWorkspace(result.data.state);
            return Promise.all([loadItems(true), 刷新两个库()]).then(renderPicker);
        }).then(function () {
            $('banner').textContent = '已经不用这一版当原版来源了（文件没动）';
        }).catch(function (error) {
            $('banner').textContent = '清不掉：' + error.message;
        });
    });
    // 拖进来的可能是一个 jar、一个安装包，也可能是一个文件夹（游戏目录 / 版本夹 / 数据包）：
    // 文件按 jar 认，文件夹走服务端的 识别目录，需要选版本时会弹版本框。以前只认 jar，拖
    // 文件夹进来什么都不发生，玩家会以为"拖放坏了"。
    function 拖入路径(路) {
        if (!路) {
            $('banner').textContent = '读不到拖进来的路径，改用「＋ 加文件 / jar」选吧';
            return;
        }
        var 名字 = 路.split(/[\\/]/).pop();
        $('banner').textContent = '正在读 ' + 名字 + '…';
        正在扫描(true, '正在读取 ' + 名字 + '…', '读完会直接刷新配方库，不用再点「重新扫描」');
        postJson('/api/add-path', { path: 路 }).then(function (result) {
            if (result.status !== 200 || !result.data.ok) {
                $('banner').textContent = (result.data && result.data.error) ||
                    ('读不了：' + result.status);
                正在扫描(false);
                return;
            }
            var 数据 = result.data;
            if (数据.kind === 'choose-version') {
                正在扫描(false);
                开版本选择(数据.root, 数据.versions || [], 数据.state);
                return;
            }
            return 收下目录(数据);
        }).catch(function (错误) {
            正在扫描(false);
            $('banner').textContent = '读不了：' + 错误.message;
        });
    }
    // ==== 区块：版本选择 ====
    $('verList').addEventListener('click', function (event) {
        var 钮 = event.target.closest('button[data-version]');
        if (钮) {
            选版本(钮.getAttribute('data-version'));
        }
    });
    $('verCancel').addEventListener('click', 关版本选择);
    if (location.hash.indexOf('debug') >= 0) {
        window.__调试 = {
            开版本选择: 开版本选择, 选版本: 选版本, 收下目录: 收下目录,
            识别目录结果: function () { return 待选版本; }
        };
    }
    // 拖进来的文件只有文件名、没有真实路径：浏览器里 File 对象本来就不带路径，
    // 窗口版（WebView2）也一样。真实路径得靠 启动器.py 里那条 pywebview DOM 拖放监听
    // （它会给每个文件塞 pywebviewFullPath）转进 __落下文件。以前这儿直接读
    // dataTransfer.files[0].pywebviewFullPath，永远是 undefined → 拖 jar / exe 全没反应。
    function 处理落下(路们) {
        window.__落下回 = 1;
        if (!路们 || !路们.length) {
            $('banner').textContent = '没读出拖进来的文件路径，点「＋ 加文件 / jar」选一下吧';
            return;
        }
        var 路 = 路们[0];
        if (/\.exe$/i.test(路)) {
            按住确认('用这个安装包更新？',
                '会静默覆盖安装到当前目录，编辑器装完自动关掉。\n' +
                路 + '\n\n按住下面的按钮 1.5 秒才开始。',
                1500, function () { 本地安装(路); }, '按住 1.5 秒覆盖更新');
            return;
        }
        // 剩下的（jar / 文件夹 / 认不出的）都交给服务端判断：文件夹名里也可能带点，
        // 前端光看名字分不出是文件还是目录。
        拖入路径(路);
    }
    window.__落下文件 = 处理落下;
    // ==== 区块：拖文件进窗口（jar / 文件夹 / 安装包） ====
    window.addEventListener('dragover', function (event) {
        var 类型 = event.dataTransfer && event.dataTransfer.types;
        if (类型 && Array.prototype.indexOf.call(类型, 'Files') >= 0) {
            event.preventDefault();
            event.dataTransfer.dropEffect = 'copy';
        }
    });
    window.addEventListener('drop', function (event) {
        var 文件们 = event.dataTransfer && event.dataTransfer.files;
        if (!文件们 || !文件们.length) {
            return;   // 格子之间拖着玩的，不算
        }
        event.preventDefault();
        if (window.__落下桥) {
            // 路径在 启动器.py 那边取，取到会回调 __落下文件；这里先别插嘴，只留个兜底
            window.__落下回 = 0;
            setTimeout(function () {
                if (!window.__落下回) {
                    $('banner').textContent =
                        '这个窗口没接到拖进来文件的路径，点「＋ 加文件 / jar」选一下吧';
                }
            }, 1600);
            return;
        }
        var 路们 = [];
        for (var i = 0; i < 文件们.length; i++) {
            if (文件们[i].pywebviewFullPath) {
                路们.push(文件们[i].pywebviewFullPath);
            }
        }
        处理落下(路们);
    });
    // ==== 区块：烹饪 / 修理台参数 ====
    $('cookXp').addEventListener('input', function () {
        state.data.cooking.experience = Number(this.value) || 0;
        updateJson();
    });
    $('cookTime').addEventListener('input', function () {
        state.data.cooking.time = Math.max(1, Number(this.value) || 200);
        updateJson();
    });
    $('repairTag').addEventListener('input', function () {
        state.data.repair.tag = this.value.trim();
        updateJson();
    });
    $('repairMode').addEventListener('change', function () {
        state.data.repair.mode = this.value;
        renderRepair();
        updateJson();
    });
    $('repairValue').addEventListener('input', function () {
        var value = Number(this.value);
        if (!isFinite(value)) {
            return;
        }
        if (state.data.repair.mode === 'batch') {
            state.data.repair.batch = Math.max(1, Math.round(value));
        } else {
            state.data.repair.ratio = Math.min(1, Math.max(0.01, value / 100));
        }
        updateJson();
    });
    $('repairTier').addEventListener('input', function () {
        state.data.repair.minTier = Math.max(1, Math.round(Number(this.value) || 1));
        updateJson();
    });
    $('repairXpKind').addEventListener('change', function () {
        state.data.repair.xpKind = this.value;
        updateJson();
    });
    $('repairXp').addEventListener('input', function () {
        state.data.repair.xp = Math.max(0, Math.round(Number(this.value) || 0));
        updateJson();
    });
    $('wsList').addEventListener('click', function (event) {
        var button = event.target.closest('button[data-remove]');
        if (!button) {
            return;
        }
        postJson('/api/workspace/remove', { path: button.getAttribute('data-remove') })
            .then(function (result) {
                if (result.status !== 200) {
                    $('banner').textContent = '移除失败：' +
                        (result.data.error || result.status);
                    return;
                }
                applyWorkspace(result.data.state);
                return Promise.all([loadItems(true), 刷新两个库()]).then(function () {
                    renderPicker();
                });
            });
    });
    // ==== 区块：配方库（搜索 / 筛选 / 点一条） ====
    $('rsearch').addEventListener('input', function () {
        state.browse.query = this.value;
        renderRecipeList();
    });
    $('rchips').addEventListener('click', function (event) {
        var 折 = event.target.closest('button[data-fold]');
        if (折) {
            state.browse.fold = !state.browse.fold;
            renderRecipeChips();
            return;
        }
        var button = event.target.closest('button[data-kind]');
        if (!button) {
            return;
        }
        state.browse.kind = button.getAttribute('data-kind');
        state.browse.fold = !!粹纮种(state.browse.kind);
        renderRecipeChips();
        renderRecipeList();
    });
    document.addEventListener('pointerdown', function (event) {
        // 点折外面就收起来；点折里面（包括上面那排别的片）交给 rchips 自己的 click
        if (!state.browse.fold || !event.target || !event.target.closest ||
                event.target.closest('#rchips')) {
            return;
        }
        state.browse.fold = false;
        renderRecipeChips();
    });
    $('recipeList').addEventListener('click', function (event) {
        var 组 = event.target.closest('.loot-group');
        if (组) {
            var 键 = 组.getAttribute('data-group');
            配方库.收起[键] = !配方收着(键);
            renderRecipeList();
            return;
        }
        var row = event.target.closest('.recipe-row');
        if (row) {
            焦点.区 = '配方库';
            openRecipe(row.getAttribute('data-src'), row.getAttribute('data-id'));
        }
    });
    // ==== 区块：右边 json 栏（编写 / 确认 / 另存 / 复制） ====
    $('jsonEdit').addEventListener('click', function () {
        切json编辑(true);
    });
    $('jsonApply').addEventListener('click', 应用json);
    $('jsonCancel').addEventListener('click', function () {
        切json编辑(false);
    });
    $('jsonSaveAs').addEventListener('click', json另存为);
    $('copy').addEventListener('click', function () {
        copyText(状态json.在编 ? $('jsonEditBox').value : $('jsonOut').textContent);
        $('banner').textContent = 'json 已复制';
    });
    // ==== 区块：泛用可视化（模组配方：开关 / 右键 / 拖放 / 点击） ====
    $('genericStart').addEventListener('click', function () {
        if (!state.raw) {
            return;
        }
        if (!刷新泛用入口().有东西) {
            return;
        }
        问一下('试试可视化改？',
            '这个配方格式编辑器不认得，格子是按 json 里的材料 / 产物猜出来的：\n' +
            '· 只换物品：不加格、不删格，结构跟原文件一模一样\n' +
            '· 别的字段（类型、分类、模组自己的参数）原样保留\n' +
            '· 猜的界面不保证游戏认：改完先「另存为」存一份试试，别直接盖原文件',
            '懂了，开吧').then(function (行) {
            if (!行 || !state.raw) {
                return;
            }
            泛用.开 = true;
            泛用.模型 = core.泛用猜(state.raw.json);
            泛用.选中 = -1;
            画泛用();
            $('banner').textContent = '可视化改开着：点一格，再点右边物品换过去';
        });
    });
    $('genericOff').addEventListener('click', function () {
        泛用重置();
        画泛用();
        $('banner').textContent = '关掉了可视化，还是按 json 原样编辑';
    });
    $('genericAdd').addEventListener('click', 泛用加格);
    $('gMenuCopy').addEventListener('click', function () {
        var 号 = Number($('gMenu').getAttribute('data-gslot'));
        关泛用菜单();
        var 项 = 泛用格们()[号];
        if (项 && 项.id) {
            copyText(项.类型 === '标签' ? '#' + 项.id : 项.id);
            $('banner').textContent = 'id 已复制：' + (项.类型 === '标签' ? '#' : '') + 项.id;
        }
    });
    $('gMenuSniff').addEventListener('click', function () {
        var 号 = Number($('gMenu').getAttribute('data-gslot'));
        关泛用菜单();
        var 项 = 泛用格们()[号];
        if (项 && 项.id) {
            打开嗅探(core.拆物品(项.id).id, 'result', 菜单坐标());
        }
    });
    $('gMenuAdd').addEventListener('click', function () {
        关泛用菜单();
        泛用加格();
    });
    $('gMenuCand').addEventListener('click', function () {
        var 号 = Number($('gMenu').getAttribute('data-gslot'));
        关泛用菜单();
        开候选('g', 号);
    });
    $('gMenuAir').addEventListener('click', function () {
        var 号 = Number($('gMenu').getAttribute('data-gslot'));
        关泛用菜单();
        泛用清空(号);
    });
    $('gMenuDel').addEventListener('click', function () {
        var 号 = Number($('gMenu').getAttribute('data-gslot'));
        关泛用菜单();
        泛用删格(号);
    });
    $('genericBody').addEventListener('click', function (event) {
        var 格 = event.target.closest('[data-gslot]');
        if (!格) {
            return;
        }
        var 号 = Number(格.getAttribute('data-gslot'));
        // 多选格里点某一种：只针对那一种
        var 子钮 = event.target.closest('[data-gsub]');
        if (子钮) {
            var k = Number(子钮.getAttribute('data-gsub'));
            if (event.shiftKey) {
                泛用删子(号, k);
                return;
            }
            泛用.选中 = 号;
            泛用.子选 = k;
            if (state.选品) {
                var 放谁 = state.选品;
                泛用放物品到(号, 放谁);
                state.选品 = null;
                renderPicker();
                renderTools();
                return;
            }
            var 那件 = 泛用格们()[号].子[k];
            画泛用();
            $('banner').textContent = '选中第 ' + (号 + 1) + ' 格的第 ' + (k + 1) + ' 种（' +
                (那件.类型 === '标签' ? '标签 #' + 那件.id : 那件.id) +
                '）：点右边物品换掉它，Shift 点 = 删这一种';
            return;
        }
        if (event.shiftKey) {
            泛用删格(号);
            return;
        }
        泛用.选中 = 号;
        泛用.子选 = -1;
        if (state.选品) {
            var 要放 = state.选品;
            泛用放物品到(号, 要放);
            state.选品 = null;
            renderPicker();
            renderTools();
            return;
        }
        var 项 = 泛用格们()[号];
        if (项 && 项.类型 === '看不懂') {
            $('banner').textContent = '这一格看不懂，原样留着';
        } else if (项 && 项.类型 === '多选') {
            $('banner').textContent = '选中第 ' + (号 + 1) + ' 格（任意 ' + 项.子.length +
                ' 种）：点里面的某个图标 = 只换那一种；点格子外面 = 整组换';
        } else if (项) {
            $('banner').textContent = '选中第 ' + (号 + 1) + ' 格（' +
                (项.类型 === '标签' ? '标签 #' + 项.id : '物品 ' + 项.id) +
                '）：点右边物品再点这里放进来，或者 Shift 点物品直接塞';
        }
        画泛用();
    });
    $('askOk').addEventListener('click', function () {
        关问(true);
    });
    $('askCancel').addEventListener('click', function () {
        关问(false);
    });
    $('loadRecipe').addEventListener('click', function () {
        if (!state.browse.json) {
            return;
        }
        try {
            loadIntoEditor(state.browse.json, state.browse.id, state.browse.rel,
                state.browse.src, state.browse.root);
        } catch (error) {
            $('recipePath').textContent = error.message;
        }
    });
    $('copyRecipe').addEventListener('click', function () {
        copyText(预览编.现在 === 'recipe' ? $('recipeJsonBox').value : state.browse.jsonText);
    });
    $('recipeEdit').addEventListener('click', function () {
        if (!state.browse.json) {
            return;
        }
        预览开编('recipe', true);
    });
    $('recipeApply').addEventListener('click', function () {
        预览应用('recipe');
    });
    $('recipeCancelEdit').addEventListener('click', function () {
        预览开编('recipe', false);
    });
    $('recipeSaveAs').addEventListener('click', function () {
        var 对象 = 预览json('recipe');
        if (!对象) {
            return;
        }
        存预览json(对象, state.browse.id, 'recipe', state.browse.root);
    });
    document.addEventListener('click', function (event) {
        var button = event.target.closest('button[data-copy]');
        if (!button) {
            return;
        }
        var cmd = button.getAttribute('data-copy');
        copyText(cmd);
        $('banner').textContent = '已复制 ' + cmd;
    });
    // ==== 区块：战利品库 + 预览工具条 ====
    $('lsearch').addEventListener('input', function () {
        loot.query = this.value;
        renderLootList();
    });
    $('lootHideSelf').addEventListener('change', function () {
        loot.hideSelfDrops = this.checked;
        renderLootList();
    });
    $('lchips').addEventListener('click', function (event) {
        var 片 = event.target.closest('button[data-kind]');
        if (!片) {
            return;
        }
        loot.kind = 片.getAttribute('data-kind');
        $('lootList').scrollTop = 0;
        renderLootList();
    });
    $('lootList').addEventListener('click', function (event) {
        var 组 = event.target.closest('.loot-group');
        if (组) {
            var 键 = 组.getAttribute('data-group');
            loot.收起[键] = !库收着(loot, 键);
            renderLootList();
            return;
        }
        var row = event.target.closest('.recipe-row');
        if (row) {
            焦点.区 = '战利品库';
            var id = row.getAttribute('data-id');
            var src = row.getAttribute('data-src');
            var full = loot.list.filter(function (one) {
                return one.id === id && one.src === src;
            })[0];
            openLootPreview(full || {
                src: src,
                id: id,
                rel: row.getAttribute('data-rel'),
                root: row.getAttribute('data-root')
            });
            标战利品行(row);
        }
    });
    $('loadLoot').addEventListener('click', loadLootIntoEditor);
    function 预览点选(event) {
        var 物 = event.target.closest('[data-item]');
        if (!物) {
            return;
        }
        var 件们 = String(物.getAttribute('data-item') || '').split('|')
            .filter(function (one) { return !!one; });
        var 小框 = event.target.closest('i[data-alt]');
        if (小框 && 件们.length > 1) {
            var 号 = parseInt(小框.getAttribute('data-alt'), 10);
            if (件们[号]) {
                件们 = [件们[号]];
            }
        }
        if (!件们.length) {
            return;
        }
        state.预览物品 = { id: 件们[0] };
        $('banner').textContent = '选中：' + displayName(件们[0]) +
            '（Ctrl+C 复制，右键更多）';
    }
    // ==== 区块：预览点选 ====
    $('recipePreview').addEventListener('click', 预览点选);
    $('lootPreview').addEventListener('click', 预览点选);
    $('copyLoot').addEventListener('click', function () {
        copyText(预览编.现在 === 'loot' ? $('lootJsonBox').value : $('lootJson').textContent);
    });
    $('lootEdit').addEventListener('click', function () {
        if (!state.lootPreview) {
            return;
        }
        预览开编('loot', true);
    });
    $('lootApply').addEventListener('click', function () {
        预览应用('loot');
    });
    $('lootCancelEdit').addEventListener('click', function () {
        预览开编('loot', false);
    });
    $('lootSaveAs').addEventListener('click', function () {
        var 预 = state.lootPreview;
        if (!预) {
            return;
        }
        var 对象 = 预览json('loot');
        if (!对象) {
            return;
        }
        存预览json(对象, 预.row.id, 'loot', 预.row.root);
    });
    $('lootAddPool').addEventListener('click', function () {
        var model = 准备战利品模型(state.data.mode);
        model.pools.push({
            rolls: { mode: 'fixed', min: 1, max: 1 },
            bonus: { mode: 'fixed', min: 0, max: 0 },
            entries: [], raw: {}
        });
        renderLootEdit();
        updateJson();
    });
    $('lootFolder').addEventListener('input', function () {
        $('lootWhere').textContent = '存到 ' + 战利品位置();
    });
    // ==== 区块：战利品编辑器（池 / 条目 / 拖放 / 输入） ====
    // 长按删除：删池 / 行 × / 子条目 ×，按住 0.7 秒就删（Shift 点还是立即删）。
    // 长按成功时补一个带 Shift 的 click，复用下面那条删除分支，别的逻辑不用抄一遍。
    var 长按删除 = { 钮: null, 定时: 0, 完成了: false };
    function 取消长按删除() {
        if (长按删除.定时) {
            clearTimeout(长按删除.定时);
            长按删除.定时 = 0;
        }
        if (长按删除.钮) {
            长按删除.钮.classList.remove('holding');
        }
        长按删除.钮 = null;
    }
    $('lootPools').addEventListener('pointerdown', function (event) {
        if (!isLootMode() || !lootEdit.model || event.button !== 0 || event.shiftKey) {
            return;
        }
        var 钮 = event.target.closest('[data-action]');
        if (!钮) {
            return;
        }
        var 动作 = 钮.getAttribute('data-action');
        if (动作 !== 'del-pool' && 动作 !== 'del-entry' && 动作 !== 'del-child') {
            return;
        }
        长按删除.钮 = 钮;
        长按删除.完成了 = false;
        钮.classList.add('holding');
        长按删除.定时 = setTimeout(function () {
            长按删除.定时 = 0;
            长按删除.完成了 = true;
            取消长按删除();
            钮.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
        }, 700);
    });
    window.addEventListener('pointerup', 取消长按删除);
    window.addEventListener('pointercancel', 取消长按删除);
    $('lootPools').addEventListener('click', function (event) {
        if (!isLootMode() || !lootEdit.model) {
            return;
        }
        var poolNode = event.target.closest('.loot-pool');
        if (!poolNode) {
            return;
        }
        焦点.区 = '掉落';
        var poolIndex = parseInt(poolNode.getAttribute('data-pool'), 10);
        var pool = lootEdit.model.pools[poolIndex];
        if (!pool) {
            return;
        }
        var 点到的行 = event.target.closest('.loot-row');
        var 控件 = event.target.closest(
            'input, select, label, button:not([data-action="pick"], [data-action="pick-child"])');
        var 子行 = event.target.closest('.loot-kid-line');
        if (子行 && 点到的行 && !控件) {
            var 父号 = parseInt(点到的行.getAttribute('data-entry'), 10);
            var 父条 = pool.entries[父号];
            var 子号 = parseInt(子行.getAttribute('data-child'), 10);
            var 子 = 父条 && Array.isArray(父条.children) ? 父条.children[子号] : null;
            if (子) {
                if (要删点击(event)) {
                    父条.children.splice(子号, 1);
                    state.lootSel = { pool: poolIndex, entry: 父号,
                        child: Math.max(0, 子号 - 1) };
                    renderLootEdit();
                    updateJson();
                    $('banner').textContent = '已删掉这条子条目';
                    return;
                }
                var 要放 = 当前物品();
                if (要放) {
                    换物品(子, { kind: 'minecraft:item', name: 要放 });
                    if (!state.brushMode) {
                        state.选品 = null;
                    }
                    state.lootSel = { pool: poolIndex, entry: 父号, child: 子号 };
                    renderLootEdit();
                    updateJson();
                    renderPicker();
                    renderTools();
                    $('banner').textContent = '已放入：' + displayName(要放);
                    return;
                }
                state.lootSel = { pool: poolIndex, entry: 父号, child: 子号 };
                renderLootEdit();
                $('banner').textContent = 子.name
                    ? '选中：' + displayName(子.name)
                    : '选中这一条，再点右边物品填进来';
                return;
            }
        }
        if (要删点击(event) && 点到的行 && !控件) {
            var 行号 = parseInt(点到的行.getAttribute('data-entry'), 10);
            var 待清 = pool.entries[行号];
            if (待清 && String(待清.name || '').trim() && 清空物品(待清)) {
                state.lootSel = { pool: poolIndex, entry: 行号 };
                renderLootEdit();
                updateJson();
                $('banner').textContent = '已清空这条的物品';
            } else if (待清) {
                pool.entries.splice(行号, 1);
                state.lootSel = null;
                renderLootEdit();
                updateJson();
                $('banner').textContent = '已删掉这一条';
            }
            return;
        }
        if (state.选品 && 点到的行 && !控件 &&
            放置到掉落(poolIndex, parseInt(点到的行.getAttribute('data-entry'), 10))) {
            return;
        }
        if (state.brushMode && state.brush && 点到的行 &&
            !event.target.closest('input, select, button, label')) {
            var 目标掉落 = pool.entries[parseInt(点到的行.getAttribute('data-entry'), 10)];
            if (目标掉落 && (目标掉落.kind === 'minecraft:item' ||
                目标掉落.kind === 'minecraft:tag' || 目标掉落.kind === 'minecraft:loot_table')) {
                目标掉落.kind = 'minecraft:item';
                目标掉落.name = state.brush;
                目标掉落.raw = { type: 'minecraft:item' };
                renderLootEdit();
                updateJson();
                return;
            }
        }
        if (点到的行 && !控件 && !子行) {
            state.lootSel = { pool: poolIndex,
                entry: parseInt(点到的行.getAttribute('data-entry'), 10) };
            renderLootEdit();
            return;
        }
        var action = event.target.closest('[data-action]');
        if (!action) {
            return;
        }
        var kind = action.getAttribute('data-action');
        var rowIndex = parseInt(action.getAttribute('data-entry'), 10);
        // 删东西不再是一点就没：要么按住 0.7 秒（上面 pointerdown 那套），要么 Shift 点
        if (kind === 'del-pool' || kind === 'del-entry' || kind === 'del-child') {
            // 长按补发的那一下带 Shift，要放过去；随后松手带来的真 click 才吞掉
            if (长按删除.完成了 && !event.shiftKey) {
                长按删除.完成了 = false;
                return;
            }
            if (!event.shiftKey) {
                $('banner').textContent = '按住 0.7 秒，或者按住 Shift 点，才删得掉';
                return;
            }
        }
        if (kind === 'add-entry') {
            pool.entries.push({
                kind: 'minecraft:item', name: '', weight: 1,
                countMode: 'fixed', countMin: 1, countMax: 1, raw: {}
            });
            state.lootSel = { pool: poolIndex, entry: pool.entries.length - 1 };
        } else if (kind === 'del-pool') {
            lootEdit.model.pools.splice(poolIndex, 1);
            state.lootSel = null;
        } else if (kind === 'del-entry') {
            pool.entries.splice(rowIndex, 1);
            state.lootSel = null;
        } else if (kind === 'add-child') {
            var 父条 = pool.entries[rowIndex];
            if (!父条) {
                return;
            }
            if (!Array.isArray(父条.children)) {
                父条.children = [];
            }
            父条.children.push(新子条目());
            state.lootSel = { pool: poolIndex, entry: rowIndex,
                child: 父条.children.length - 1 };
        } else if (kind === 'del-child') {
            var 父二 = pool.entries[rowIndex];
            var 子号二 = parseInt(action.getAttribute('data-child'), 10);
            if (父二 && Array.isArray(父二.children)) {
                父二.children.splice(子号二, 1);
            }
            state.lootSel = { pool: poolIndex, entry: rowIndex,
                child: Math.max(0, 子号二 - 1) };
        } else if (kind === 'del-fn') {
            var fnIndex = parseInt(action.getAttribute('data-fn'), 10);
            var 目标条 = 附加宿主(event);
            var 函数表 = 目标条 && 目标条.raw && 目标条.raw.functions;
            if (Array.isArray(函数表) && 函数表[fnIndex]) {
                函数表.splice(fnIndex, 1);
            }
        } else if (kind === 'del-cond') {
            var 条件号 = parseInt(action.getAttribute('data-cond'), 10);
            var 条主 = 掉落宿主(event);
            var 条件们 = 条主 && 条主.raw && 条主.raw.conditions;
            if (Array.isArray(条件们) && 条件们[条件号]) {
                条件们.splice(条件号, 1);
                if (!条件们.length) {
                    delete 条主.raw.conditions;
                }
            }
        } else if (kind === 'pick') {
            state.lootSel = { pool: poolIndex, entry: rowIndex };
            renderLootEdit();
            return;
        } else {
            return;
        }
        renderLootEdit();
        updateJson();
    });
    $('lootPools').addEventListener('change', function (event) {
        var 加 = event.target.getAttribute('data-add-fn');
        if (加 === null || !isLootMode() || !lootEdit.model) {
            return;
        }
        var id = event.target.value;
        var entry = 附加宿主(event);
        if (!entry || !id || !可加附加[id]) {
            event.target.value = '';
            return;
        }
        entry.raw = entry.raw || {};
        if (!Array.isArray(entry.raw.functions)) {
            entry.raw.functions = [];
        }
        entry.raw.functions.push(可加附加[id]());
        renderLootEdit();
        updateJson();
    });
    $('lootPools').addEventListener('change', function (event) {
        var 加 = event.target.getAttribute('data-add-cond');
        if (加 === null || !isLootMode() || !lootEdit.model) {
            return;
        }
        var id = event.target.value;
        var entry = 掉落宿主(event);
        if (!entry || !id || !可加条件[id]) {
            event.target.value = '';
            return;
        }
        entry.raw = entry.raw && typeof entry.raw === 'object' ? entry.raw : {};
        if (!Array.isArray(entry.raw.conditions)) {
            entry.raw.conditions = [];
        }
        entry.raw.conditions.push(可加条件[id]());
        renderLootEdit();
        updateJson();
        $('banner').textContent = '加了条件：' + (条件短名[id] || id);
    });
    $('lootPools').addEventListener('change', function (event) {
        if (event.target.getAttribute('data-field') !== 'kind' ||
            !isLootMode() || !lootEdit.model) {
            return;
        }
        var 行 = event.target.closest('.loot-row');
        var 池节点 = event.target.closest('.loot-pool');
        var 池 = 池节点 ? parseInt(池节点.getAttribute('data-pool'), 10) : NaN;
        var 条号 = 行 ? parseInt(行.getAttribute('data-entry'), 10) : NaN;
        var 池对象 = isNaN(池) ? null : lootEdit.model.pools[池];
        var 条 = 池对象 && !isNaN(条号) ? 池对象.entries[条号] : null;
        if (!条) {
            return;
        }
        var 新类型 = event.target.value;
        条.kind = 新类型;
        if (LootCore.是组(新类型)) {
            if (!Array.isArray(条.children) || !条.children.length) {
                条.children = [新子条目()];
            }
        }
        state.lootSel = { pool: 池, entry: 条号 };
        renderLootEdit();
        updateJson();
        $('banner').textContent = '这条改成「' + (
            { 'minecraft:item': '物品', 'minecraft:tag': '标签', 'minecraft:loot_table': '引用表',
              'minecraft:alternatives': '其中一种', 'minecraft:group': '全都给',
              'minecraft:sequence': '按顺序给', 'minecraft:empty': '空' }[新类型] || 新类型) + '」了';
    });
    $('lootPools').addEventListener('click', function (event) {
        var 钮 = event.target.closest('[data-field="lootFormulaPick"]');
        if (!钮 || !isLootMode() || !lootEdit.model) {
            return;
        }
        var entry = 附加宿主(event);
        if (!entry) {
            return;
        }
        开配方弹层(钮, LootCore.读配方卡(读nbt(entry)), function (值) {
            var 选中 = null;
            配方纸选项们().forEach(function (选项) {
                if (选项.value === 值) {
                    选中 = 选项;
                }
            });
            写nbt(entry, 选中 ? LootCore.配方卡标签(选中.value, 选中.产物) : '');
            renderLootEdit();
            updateJson();
            $('banner').textContent = 选中 ? '这张配方纸对应：' + 选中.屏
                : '这张卡没绑配方，工匠台里认不出';
        });
    });
    // ==== 区块：nbt 框右键菜单（清空 / 附魔…），三个 nbt 框共用一套 ====
    document.addEventListener('contextmenu', function (event) {
        var 框 = event.target.closest('.loot-nbt, #outNbt, .cand-nbt');
        if (!框) {
            return;
        }
        event.preventDefault();
        开nbt菜单(框, event);
    });
    $('nbtMenu').addEventListener('click', function (event) {
        var 行 = event.target.closest('[data-nbtdo]');
        if (!行) {
            return;
        }
        var 动作 = 行.getAttribute('data-nbtdo');
        if (动作 === 'clear') {
            nbt清空();
        } else if (动作 === 'ench') {
            nbt开附魔();
        } else if (动作 === 'map') {
            nbt开地图();
        }
    });
    // 地图弹层：点一条就换；点外面 / Esc / 窗口变化都关掉
    document.addEventListener('click', function (event) {
        var 行 = event.target.closest('#mapPop [data-地图]');
        if (!行) {
            return;
        }
        用地图项(行.getAttribute('data-地图'));
    });
    document.addEventListener('pointerdown', function (event) {
        if (!地图弹层.层 || 地图弹层.层.hidden) {
            return;
        }
        if (event.target.closest('#mapPop') || event.target.closest('#nbtMenu')) {
            return;
        }
        关地图弹层();
    }, true);
    // 附魔书：点「附魔」开弹层，选完把 StoredEnchantments 写进 nbt
    $('lootPools').addEventListener('click', function (event) {
        var 钮 = event.target.closest('[data-field="enchOpen"]');
        if (!钮 || !isLootMode() || !lootEdit.model) {
            return;
        }
        var entry = 附加宿主(event);
        if (!entry) {
            return;
        }
        开附魔弹层(钮, function (表) {
            写nbt(entry, 附魔标签(entry.name, 表));
            renderLootEdit();
            updateJson();
            $('banner').textContent = '战利品 nbt：' + 表.map(function (e) {
                return (e.名 || displayName(e.id)) + ' ' + e.lvl;
            }).join('、');
        });
    });
    // 手改完 nbt（输入框 blur）后重画一次，让上面的配方按钮跟着变
    $('lootPools').addEventListener('change', function (event) {
        if (event.target.getAttribute('data-field') !== 'lootNbt' ||
            !isLootMode() || !lootEdit.model) {
            return;
        }
        renderLootEdit();
    });
    $('lootPools').addEventListener('input', function (event) {
        var field = event.target.getAttribute('data-field');
        if (!field || !isLootMode() || !lootEdit.model) {
            return;
        }
        if (field === 'lootNbt') {
            var nbt宿主 = 附加宿主(event);
            if (nbt宿主) {
                写nbt(nbt宿主, event.target.value);
                updateJson();
            }
            return;
        }
        if (field === 'condChance') {
            var 条件号二 = parseInt(event.target.getAttribute('data-cond'), 10);
            var 宿主二 = 掉落宿主(event);
            var 条件们二 = 宿主二 && 宿主二.raw && 宿主二.raw.conditions;
            var 条二 = Array.isArray(条件们二) ? 条件们二[条件号二] : null;
            if (条二) {
                条二.chance = Math.max(0, Math.min(100,
                    Number(event.target.value) || 0)) / 100;
                updateJson();
            }
            return;
        }
        var poolNode = event.target.closest('.loot-pool');
        var pool = lootEdit.model.pools[parseInt(poolNode.getAttribute('data-pool'), 10)];
        if (!pool) {
            return;
        }
        var value = Math.max(0, parseInt(event.target.value, 10) || 0);
        var rowNode = event.target.closest('.loot-row');
        if (field === 'rollsMin') {
            pool.rolls.min = value;
            pool.rolls.mode = pool.rolls.min === pool.rolls.max ? 'fixed' : 'range';
        } else if (field === 'rollsMax') {
            pool.rolls.max = Math.max(pool.rolls.min, value);
            pool.rolls.mode = pool.rolls.min === pool.rolls.max ? 'fixed' : 'range';
        } else if (field === 'bonusMin') {
            pool.bonus.min = value;
            pool.bonus.max = value;
            pool.bonus.mode = 'fixed';
        } else if (rowNode) {
            var entry = pool.entries[parseInt(rowNode.getAttribute('data-entry'), 10)];
            if (!entry) {
                return;
            }
            if (field === 'weight') {
                entry.weight = Math.max(1, value);
            } else if (field === 'countMin') {
                entry.countMin = Math.max(1, value);
                entry.countMax = Math.max(entry.countMin, entry.countMax);
            } else if (field === 'countMax') {
                entry.countMax = Math.max(entry.countMin, Math.max(1, value));
            } else if (field === 'kidCountMin' || field === 'kidCountMax') {
                var 子号四 = parseInt(event.target.getAttribute('data-child'), 10);
                var 子四 = Array.isArray(entry.children) ? entry.children[子号四] : null;
                if (!子四) {
                    return;
                }
                if (field === 'kidCountMin') {
                    子四.countMin = Math.max(1, value);
                    子四.countMax = Math.max(子四.countMin, 子四.countMax);
                } else {
                    子四.countMax = Math.max(子四.countMin, Math.max(1, value));
                }
            } else if (field === 'fnCount') {
                var fnIndex = parseInt(event.target.getAttribute('data-fn'), 10);
                var 宿主 = 附加宿主(event);
                var 函数表 = 宿主 && 宿主.raw && 宿主.raw.functions;
                var fn = Array.isArray(函数表) ? 函数表[fnIndex] : null;
                if (fn && fn.function === 'minecraft:looting_enchant') {
                    fn.count = { type: 'minecraft:uniform', min: 0, max: value };
                }
            }
        }
        updateJson();
    });
    // ==== 区块：其它（JSON 开关等收尾） ====
    $('jsonShow').addEventListener('click', function () {
        var 开着 = !$('jsonCol').classList.contains('collapsed');
        if (!开着) {
            goEditTab();
            开json栏(true);
        } else {
            开json栏(false);
        }
    });
    开json栏(false);
    var 按住Shift = false;
    function 刷按钮字() {
        $('saveLabel').textContent = 按住Shift ? '覆盖' : '保存';
        $('resetLabel').textContent = 按住Shift ? '删除' : '清空';
    }
    document.addEventListener('keydown', function (event) {
        if (event.key === 'Shift' && !按住Shift) {
            按住Shift = true;
            刷按钮字();
        }
    }, true);
    document.addEventListener('keyup', function (event) {
        if (event.key === 'Shift' && 按住Shift) {
            按住Shift = false;
            刷按钮字();
        }
    }, true);
    window.addEventListener('blur', function () {
        if (按住Shift) {
            按住Shift = false;
            刷按钮字();
        }
    });
    按住才做($('save'), function (event) { return event.shiftKey ? 1000 : 250; }, function (event) {
        保存现在(!!event.shiftKey);
    });
    按住才做($('reset'), function (event) { return event.shiftKey ? 1000 : 250; }, function (event) {
        if (event.shiftKey) {
            删除当前文件();
        } else {
            清空真做();
        }
    });
    function 清空真做() {
        var mode = state.data.mode;
        if (状态json.在编) {
            切json编辑(false);
        }
        state.raw = null;
        泛用重置();
        $('viewEdit').classList.remove('raw-mode');
        state.选中项 = null;
        进度.覆盖 = false;
        进度.已有 = false;
        关模式();
        if (isLootMode()) {
            lootEdit.model = LootCore.新建(lootTypeOfMode(state.lootMode), '');
            lootEdit.rel = '';
            lootEdit.root = '';
            state.lootSel = null;
            $('name').value = '';
            $('lootFolder').value = lootFolderOfMode(state.lootMode);
            renderAll();
            $('banner').textContent = '已清空这张战利品表';
            return;
        }
        state.data = core.createState(mode);
        state.source = null;
        state.nameAuto = true;
        renderAll();
        $('banner').textContent = '已清空这条配方';
    }
    $('ver').addEventListener('click', function () {
        if ($('ver').dataset.clickable === '1') {
            checkUpdate(true);
        }
    });
    $('updateNow').addEventListener('click', runUpdate);
    $('checkUpdate').addEventListener('click', function () {
        checkUpdate(true);
    });
    $('updateLater').addEventListener('click', function () {
        $('updateBar').hidden = true;
    });
    $('uninstall').addEventListener('click', 打开卸载);
    $('quitYes').addEventListener('click', 进入按住);
    $('quitNo').addEventListener('click', function () {
        停表();
        $('quitModal').hidden = true;
    });
    $('holdButton').addEventListener('pointerdown', 按住开始);
    window.addEventListener('pointerup', 按住结束);
    window.addEventListener('pointercancel', 按住结束);
    document.addEventListener('keydown', function (event) {
        var 键 = String(event.key || '').toLowerCase();
        if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
            return;
        }
        if (键 !== 'c' && 键 !== 'v') {
            return;
        }
        var 活 = document.activeElement;
        if (活 && 活.closest && 活.closest('input, textarea, select')) {
            return;
        }
        var 选字 = window.getSelection ? String(window.getSelection()) : '';
        if (选字) {
            return;
        }
        var 预览物 = 当前预览物品();
        if (预览物) {
            event.preventDefault();
            if (键 === 'c') {
                复制预览物品(预览物);
            } else {
                粘贴到编辑页();
            }
            return;
        }
        var 目 = 快捷键目标();
        if (!目) {
            $('banner').textContent = 键 === 'c'
                ? '先点一个格子或一条掉落，再 Ctrl+C'
                : '先点要粘到的格子或掉落，再 Ctrl+V';
            return;
        }
        event.preventDefault();
        if (键 === 'c') {
            复制目(目);
        } else {
            粘贴目(目);
        }
    });
    document.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') {
            return;
        }
        if (!$('itemMenu').hidden) {
            关闭菜单();
        }
        if (!$('addMenu').hidden) {
            关加文件();
        }
        if (!$('sniffMenu').hidden) {
            关闭嗅探菜单();
        }
        if (拖搬) {
            结束搬(null, true);
        }
        if (!$('libMenu').hidden) {
            关闭预览菜单();
        }
        if (!$('sniffPanel').hidden) {
            关闭嗅探();
        }
        if (状态json.在编) {
            切json编辑(false);
            updateJson();
        }
        if (!$('candPop').hidden) {
            关候选();
        }
        if (state.选品 || state.brushMode) {
            关模式();
        }
    });
    document.addEventListener('keydown', function (event) {
        if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
            return;
        }
        var 方向 = 方向键表[event.key] || 方向键表[String(event.key || '').toLowerCase()];
        if (!方向) {
            return;
        }
        var 活 = document.activeElement;
        if (活 && 活.closest && 活.closest('input, textarea, select, [contenteditable]')) {
            return;
        }
        if (!$('itemMenu').hidden || !$('libMenu').hidden || !$('gMenu').hidden) {
            return;
        }
        if (document.querySelector('#modal:not([hidden]), #quitModal:not([hidden]), ' +
                '#askModal:not([hidden])')) {
            return;
        }
        if (泛用.开 && state.raw) {
            if (挪泛用(方向)) {
                event.preventDefault();
            }
            return;
        }
        var 区 = 当前区();
        var 管了 = false;
        if (区 === '配方库') {
            管了 = 挪库列表(方向, 'recipeList', '配方');
        } else if (区 === '战利品库') {
            管了 = 挪库列表(方向, 'lootList', '战利品');
        } else if (区 === '掉落') {
            管了 = 挪掉落(方向) || 挪选中框(方向);
        } else if (区 === '候选') {
            管了 = 挪候选(方向);
        } else {
            管了 = 挪选中框(方向);
        }
        if (管了) {
            event.preventDefault();
        }
    });
    if (window.MutationObserver) {
        var 提示条 = $('banner');
        new MutationObserver(function () {
            提示条.title = 提示条.textContent;
        }).observe(提示条, {childList: true, characterData: true, subtree: true});
    }
}