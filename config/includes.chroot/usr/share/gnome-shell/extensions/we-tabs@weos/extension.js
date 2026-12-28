// WE OS: plocha ve vzhledu prohlizece (GNOME 48)
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const DESKTOP_APPS = [
    ['org.gnome.Nautilus.desktop'],
    ['google-chrome.desktop', 'firefox-esr.desktop'],
    ['org.gnome.Software.desktop'],
    ['org.gnome.Settings.desktop'],
];

export default class WeTabs extends Extension {
    enable() {
        this._tabs = new Map();
        this._floating = new Set();
        this._timers = new Set();
        this._signals = [];
        this._last = [];
        this._grab = null;

        // bile nabidky, stejne jako lista
        this._oldScheme = Main.sessionMode.colorScheme;
        Main.sessionMode.colorScheme = 'force-light';
        Main.loadTheme();
        // bez docku v prehledu
        Main.overview.dash.hide();

        // Super: jen prehled karet misto prehledu GNOME
        this._cardsView = null;
        Main.overview.toggle = () => (this._cardsView ? this._closeCards() : this._openCards());

        // gesto tremi prsty nahoru a levy horni roh: nas prehled
        this._overviewSwipe = Main.overview._swipeTracker;
        if (this._overviewSwipe)
            this._overviewSwipe.enabled = false;
        this._swipeY = 0;
        this._interface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        this._oldCorners = this._interface.get_boolean('enable-hot-corners');
        this._interface.set_boolean('enable-hot-corners', false);

        this._buildBar();
        this._buildDesktop();
        this._hidePanel();
        // oznameni az pod listou
        const lower = () => (Main.messageTray._bannerBin.translation_y = this._bar.height);
        this._barHeightId = this._bar.connect('notify::height', lower);
        lower();

        const on = (obj, name, fn) => this._signals.push([obj, obj.connect(name, fn)]);
        on(global.display, 'window-created', (_d, w) => this._later(() => this._add(w, true)));
        on(global.display, 'notify::focus-window', () => this._refresh());
        on(global.workspace_manager, 'active-workspace-changed', () => this._refresh());
        on(Main.overview, 'showing', () => this._refresh(true));
        on(Main.overview, 'hidden', () => this._refresh(false));
        on(Main.layoutManager, 'monitors-changed', () => this._place());

        this._keys = new Map();
        this._shortcut('<Control>Tab', () => this._step(1));
        this._shortcut('<Control><Shift>Tab', () => this._step(-1));
        this._shortcut('<Super>w', () => global.display.focus_window?.delete(global.get_current_time()));
        this._shortcut('<Super>k', () => this._grabEntry());
        on(global.display, 'accelerator-activated', (_d, action) => this._keys.get(action)?.());

        on(global.stage, 'captured-event', (_a, e) => this._onSwipe(e));
        this._corner = new Clutter.Actor({reactive: true, width: 3, height: 3});
        this._corner.connect('enter-event', () => {
            Main.overview.toggle();
            return Clutter.EVENT_PROPAGATE;
        });
        Main.layoutManager.addTopChrome(this._corner);

        global.get_window_actors().forEach(a => this._add(a.meta_window));
        this._place();
        this._refresh();
    }

    disable() {
        this._closeCards();
        delete Main.overview.toggle;
        if (this._overviewSwipe)
            this._overviewSwipe.enabled = true;
        this._interface.set_boolean('enable-hot-corners', this._oldCorners);
        this._interface = this._overviewSwipe = null;
        Main.layoutManager.removeChrome(this._corner);
        this._corner.destroy();
        this._corner = null;
        this._ungrab();
        this._keys.forEach((_fn, action) => global.display.ungrab_accelerator(action));
        this._keys = null;
        this._bar.disconnect(this._barHeightId);
        Main.messageTray._bannerBin.translation_y = 0;
        Main.sessionMode.colorScheme = this._oldScheme;
        Main.loadTheme();
        Main.overview.dash.show();
        this._signals.forEach(([obj, id]) => obj.disconnect(id));
        this._timers.forEach(id => GLib.source_remove(id));
        this._tabs.forEach((t, w) => t.ids.forEach(id => w.disconnect(id)));
        this._restorePanel();
        Main.layoutManager.removeChrome(this._bar);
        Main.layoutManager.removeChrome(this._desk);
        this._bar.destroy();
        this._desk.destroy();
        this._tabs = this._floating = this._timers = this._signals = this._last = null;
        this._bar = this._desk = this._strip = this._list = this._home = this._entry = null;
    }

    _shortcut(keys, action) {
        const id = global.display.grab_accelerator(keys, Meta.KeyBindingFlags.NONE);
        if (id === Meta.KeyBindingAction.NONE)
            return;
        Main.wm.allowKeybinding(Meta.external_binding_name_for_action(id), Shell.ActionMode.NORMAL);
        this._keys.set(id, action);
    }

    // --- vzhled ---
    _buildBar() {
        this._bar = new St.BoxLayout({style_class: 'we-bar', vertical: true, reactive: true});
        this._strip = new St.BoxLayout({style_class: 'we-strip'});
        this._home = this._button(_("Desktop"), () => this._desktop(), 'we-tab');
        this._list = new St.BoxLayout();
        this._strip.add_child(this._home);
        this._strip.add_child(this._list);
        this._strip.add_child(this._button('+', () => Main.overview.show(2), 'we-tool'));
        this._strip.add_child(new St.Widget({x_expand: true}));

        const tools = new St.BoxLayout({style_class: 'we-toolbar'});
        tools.add_child(this._button('←', () => this._step(-1), 'we-tool'));
        tools.add_child(this._button('→', () => this._step(1), 'we-tool'));
        this._entry = new St.Entry({
            hint_text: _("Search the web or your apps"),
            style_class: 'we-url', can_focus: true, x_expand: true,
        });
        this._entry.connect('captured-event', (_a, e) => {
            if (e.type() === Clutter.EventType.BUTTON_PRESS)
                this._grabEntry();
            return Clutter.EVENT_PROPAGATE;
        });
        this._entry.clutter_text.connect('activate', () => this._open(this._entry.get_text()));
        tools.add_child(this._entry);
        tools.add_child(this._hint(this._button('◫', () => this._split(), 'we-tool'), _("Two tabs side by side")));
        tools.add_child(this._hint(this._button('❐', () => this._toggleFloat(), 'we-tool'), _("Floating window")));

        this._bar.add_child(this._strip);
        this._bar.add_child(tools);
        this._bar.connect('captured-event', (_a, e) => this._onGrabbedEvent(e));
        Main.layoutManager.addChrome(this._bar, {affectsStruts: true, trackFullscreen: true});
    }

    // popisek po najeti mysi
    _hint(button, text) {
        const label = new St.Label({text, style_class: 'we-hint', visible: false});
        Main.layoutManager.addTopChrome(label);
        button.connect('notify::hover', () => {
            label.visible = button.hover;
            if (!button.hover)
                return;
            const [x, y] = button.get_transformed_position();
            const [, width] = label.get_preferred_width(-1);
            const m = Main.layoutManager.primaryMonitor;
            label.set_position(Math.min(x, m.x + m.width - width - 6), y + button.height + 4);
        });
        button.connect('destroy', () => {
            Main.layoutManager.removeChrome(label);
            label.destroy();
        });
        return button;
    }

    _buildDesktop() {
        this._desk = new St.BoxLayout({style_class: 'we-desk', vertical: true});
        const apps = Shell.AppSystem.get_default();
        DESKTOP_APPS.forEach(ids => {
            const app = ids.map(id => apps.lookup_app(id)).find(a => a);
            if (!app)
                return;
            const box = new St.BoxLayout({vertical: true});
            box.add_child(app.create_icon_texture(64));
            box.add_child(new St.Label({text: app.get_name(), x_align: Clutter.ActorAlign.CENTER}));
            const b = new St.Button({child: box, style_class: 'we-app'});
            b.connect('clicked', () => app.activate());
            this._desk.add_child(b);
        });
        Main.layoutManager.addChrome(this._desk);
    }

    _place() {
        const m = Main.layoutManager.primaryMonitor;
        this._bar.set_position(m.x, m.y);
        this._bar.set_width(m.width);
        this._corner.set_position(m.x, m.y);
        this._desk.set_position(m.x + 16, m.y + 96);
        this._resizeTabs();
    }

    // stavovou listu GNOME schovat a hodiny s nastavenim presunout k adrese
    _hidePanel() {
        const {quickSettings, dateMenu} = Main.panel.statusArea;
        this._moved = [dateMenu.container, quickSettings.container].map(actor => {
            const parent = actor.get_parent();
            const index = parent.get_children().indexOf(actor);
            parent.remove_child(actor);
            this._strip.add_child(actor);
            return {actor, parent, index};
        });
        Main.layoutManager.untrackChrome(Main.layoutManager.panelBox);
        Main.layoutManager.panelBox.hide();
    }

    _restorePanel() {
        this._moved.reverse().forEach(({actor, parent, index}) => {
            this._strip.remove_child(actor);
            parent.insert_child_at_index(actor, index);
        });
        this._moved = null;
        Main.layoutManager.panelBox.show();
        Main.layoutManager.trackChrome(Main.layoutManager.panelBox, {affectsStruts: true, trackFullscreen: true});
    }

    _button(label, action, style) {
        const b = new St.Button({label, style_class: style, y_align: Clutter.ActorAlign.CENTER});
        b.connect('clicked', action);
        return b;
    }

    _onSwipe(e) {
        if (e.type() !== Clutter.EventType.TOUCHPAD_SWIPE || e.get_touchpad_gesture_finger_count() !== 3)
            return Clutter.EVENT_PROPAGATE;
        const phase = e.get_gesture_phase();
        if (phase === Clutter.TouchpadGesturePhase.BEGIN) {
            this._swipeX = this._swipeY = 0;
        } else if (phase === Clutter.TouchpadGesturePhase.UPDATE) {
            const [dx, dy] = e.get_gesture_motion_delta();
            this._swipeX += dx;
            this._swipeY += dy;
        } else if (phase === Clutter.TouchpadGesturePhase.END &&
                   Math.abs(this._swipeY) > Math.max(40, Math.abs(this._swipeX))) {
            if (this._swipeY < 0)
                this._openCards();
            else
                this._closeCards();
        }
        // do stran dal prepina GNOME mezi obrazovkami
        return Clutter.EVENT_PROPAGATE;
    }

    // --- prehled karet ---
    _openCards() {
        if (this._cardsView)
            return;
        this._ungrab();
        Main.overview.hide();
        const m = Main.layoutManager.primaryMonitor;
        const top = this._bar.height;
        const view = new St.Widget({style_class: 'we-cards', reactive: true, can_focus: true,
            x: m.x, y: m.y + top, width: m.width, height: m.height - top});

        const windows = [...this._tabs.keys()];
        const cols = Math.min(4, Math.max(2, Math.ceil(Math.sqrt(windows.length))));
        const rows = Math.max(1, Math.ceil(windows.length / cols));
        const gap = 24;
        const cw = Math.floor((view.width - gap * (cols + 1)) / cols);
        const ch = Math.min(Math.floor((view.height - gap * (rows + 1)) / rows), Math.floor(cw * 0.75));

        windows.forEach((w, i) => {
            const card = new St.BoxLayout({style_class: 'we-card', vertical: true, width: cw, height: ch});
            const head = new St.BoxLayout();
            head.add_child(new St.Label({text: w.get_title() || _("Window"), x_expand: true, y_align: Clutter.ActorAlign.CENTER}));
            head.add_child(this._button('×', () => w.delete(global.get_current_time()), 'we-close'));
            card.add_child(head);

            const source = w.get_compositor_private();
            const frame = w.get_frame_rect();
            const scale = Math.min((cw - 16) / frame.width, (ch - 52) / frame.height);
            const clone = new Clutter.Clone({source, width: source.width * scale, height: source.height * scale});
            const holder = new St.Button({
                child: new St.Bin({child: clone}), x_expand: true, y_expand: true,
            });
            holder.connect('clicked', () => {
                this._closeCards();
                this._show(w);
            });
            card.add_child(holder);
            card.set_position(gap + (i % cols) * (cw + gap), gap + Math.floor(i / cols) * (ch + gap));
            view.add_child(card);
        });
        if (!windows.length)
            view.add_child(new St.Label({text: _("No open tabs"), style_class: 'we-empty', x: gap, y: gap}));

        view.connect('button-press-event', () => {
            this._closeCards();
            return Clutter.EVENT_STOP;
        });
        view.connect('key-press-event', (_a, e) => {
            if (e.get_key_symbol() === Clutter.KEY_Escape)
                this._closeCards();
            return Clutter.EVENT_STOP;
        });
        Main.layoutManager.addTopChrome(view);
        this._cardsView = view;
        this._cardsGrab = Main.pushModal(view, {actionMode: Shell.ActionMode.NORMAL});
        view.grab_key_focus();
    }

    _closeCards() {
        if (!this._cardsView)
            return;
        Main.popModal(this._cardsGrab);
        Main.layoutManager.removeChrome(this._cardsView);
        this._cardsView.destroy();
        this._cardsView = this._cardsGrab = null;
    }

    // --- psani do adresniho radku ---
    _grabEntry() {
        if (!this._grab)
            this._grab = Main.pushModal(this._bar, {actionMode: Shell.ActionMode.NORMAL});
        this._entry.grab_key_focus();
    }

    _ungrab() {
        if (!this._grab)
            return;
        Main.popModal(this._grab);
        this._grab = null;
        global.stage.set_key_focus(null);
    }

    _onGrabbedEvent(e) {
        if (!this._grab)
            return Clutter.EVENT_PROPAGATE;
        const escape = e.type() === Clutter.EventType.KEY_PRESS && e.get_key_symbol() === Clutter.KEY_Escape;
        const outside = e.type() === Clutter.EventType.BUTTON_PRESS &&
            !this._entry.contains(global.stage.get_event_actor(e));
        if (!escape && !outside)
            return Clutter.EVENT_PROPAGATE;
        this._ungrab();
        return Clutter.EVENT_STOP;
    }

    // --- karty ---
    _later(fn) {
        const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 250, () => {
            this._timers.delete(id);
            fn();
            return GLib.SOURCE_REMOVE;
        });
        this._timers.add(id);
    }

    _add(w, isNew = false) {
        if (!w || this._tabs.has(w) || w.skip_taskbar || w.get_window_type() !== Meta.WindowType.NORMAL)
            return;
        const tab = new St.BoxLayout({style_class: 'we-tab'});
        const content = new St.BoxLayout({style_class: 'we-title'});
        const app = Shell.WindowTracker.get_default().get_window_app(w);
        if (app)
            content.add_child(app.create_icon_texture(16));
        const label = new St.Label({text: w.get_title() || _("Window"), y_align: Clutter.ActorAlign.CENTER, x_expand: true});
        content.add_child(label);
        const main = new St.Button({child: content, x_expand: true});
        main.connect('clicked', () => this._show(w));
        tab.add_child(main);
        tab.add_child(this._button('×', () => w.delete(global.get_current_time()), 'we-close'));
        this._list.add_child(tab);
        const ids = [
            w.connect('notify::title', () => label.set_text(w.get_title() || _("Window"))),
            w.connect('notify::minimized', () => this._refresh()),
            w.connect('unmanaged', () => this._remove(w)),
        ];
        this._tabs.set(w, {tab, main, label, ids});
        if (isNew)
            this._ownScreen(w);
        if (w.can_maximize())
            w.maximize(Meta.MaximizeFlags.BOTH);
        this._resizeTabs();
        this._refresh();
    }

    _remove(w) {
        const t = this._tabs.get(w);
        if (!t)
            return;
        t.ids.forEach(id => w.disconnect(id));
        t.tab.destroy();
        this._tabs.delete(w);
        if (this._cardsView) {
            this._closeCards();
            this._later(() => this._openCards());
        }
        this._floating.delete(w);
        this._last = this._last.filter(x => x !== w);
        this._resizeTabs();
        this._refresh();
    }

    _show(w) {
        Main.overview.hide();
        Main.activateWindow(w);
    }

    // karty se zuzuji, kdyz jich pribyva
    _resizeTabs() {
        const m = Main.layoutManager.primaryMonitor;
        const width = Math.max(70, Math.min(210, Math.floor((m.width - 420) / Math.max(1, this._tabs.size))));
        this._tabs.forEach(t => t.tab.set_width(width));
    }

    _refresh(overview = Main.overview.visible) {
        const focus = global.display.focus_window;
        if (this._tabs.has(focus))
            this._last = [focus, ...this._last.filter(x => x !== focus)];
        const ws = global.workspace_manager.get_active_workspace();
        const empty = ![...this._tabs.keys()].some(w => !w.minimized && w.get_workspace() === ws);
        this._desk.visible = empty && !overview;
        const mark = (actor, on) => on ? actor.add_style_class_name('active') : actor.remove_style_class_name('active');
        mark(this._home, empty);
        this._tabs.forEach((t, w) => mark(t.tab, !empty && w === focus));
    }

    _desktop() {
        Main.overview.hide();
        this._tabs.forEach((_t, w) => w.minimize());
        this._refresh(false);
    }

    // sipky: predchozi a dalsi karta, plocha je prvni
    _step(by) {
        const all = [null, ...this._tabs.keys()];
        const f = global.display.focus_window;
        const now = this._desk.visible ? 0 : Math.max(0, all.indexOf(f));
        const next = all[(now + by + all.length) % all.length];
        if (next)
            this._show(next);
        else
            this._desktop();
    }

    // kazde okno na vlastni obrazovku, v prehledu tvori pas
    _ownScreen(w) {
        const ws = w.get_workspace();
        const shared = ws && ws.list_windows().some(o => o !== w && this._tabs.has(o));
        if (!shared)
            return;
        const wm = global.workspace_manager;
        let target = null;
        for (let i = 0; i < wm.n_workspaces && !target; i++) {
            const c = wm.get_workspace_by_index(i);
            if (!c.list_windows().some(o => this._tabs.has(o)))
                target = c;
        }
        target ??= wm.append_new_workspace(false, global.get_current_time());
        w.change_workspace(target);
        target.activate_with_focus(w, global.get_current_time());
    }

    // posledni dve pouzite karty vedle sebe
    _split() {
        const pair = this._last.filter(w => !w.minimized).slice(0, 2);
        if (pair.length < 2) {
            Main.notify('WE OS', _("First click the two tabs you want side by side."));
            return;
        }
        const screen = pair[0].get_workspace();
        pair[1].change_workspace(screen);
        screen.activate(global.get_current_time());
        pair.forEach((w, i) => {
            const a = w.get_work_area_current_monitor();
            const half = Math.floor(a.width / 2);
            w.unmaximize(Meta.MaximizeFlags.BOTH);
            w.move_resize_frame(true, a.x + i * half, a.y, half, a.height);
            w.activate(global.get_current_time());
        });
    }

    _toggleFloat() {
        const w = this._last[0];
        if (!w)
            return;
        if (this._floating.delete(w)) {
            w.maximize(Meta.MaximizeFlags.BOTH);
            w.unmake_above();
        } else {
            this._floating.add(w);
            const a = w.get_work_area_current_monitor();
            w.unmaximize(Meta.MaximizeFlags.BOTH);
            w.move_resize_frame(true, a.x + a.width * 0.2, a.y + a.height * 0.15, a.width * 0.6, a.height * 0.7);
            w.make_above();
        }
    }

    // adresni radek: aplikace, adresa, nebo hledani
    _open(text) {
        const t = text.trim();
        if (!t)
            return;
        this._entry.set_text('');
        this._ungrab();
        Main.overview.hide();

        const app = t.length > 1 && Gio.AppInfo.get_all().find(a =>
            a.should_show() && a.get_display_name().toLowerCase().startsWith(t.toLowerCase()));
        if (app) {
            app.launch([], global.create_app_launch_context(0, -1));
            return;
        }
        const isUrl = /^(https?:\/\/)?[^\s\/]+\.[a-z]{2,}(\/\S*)?$/i.test(t);
        const url = isUrl ? (t.startsWith('http') ? t : `https://${t}`)
            : `https://www.google.com/search?q=${encodeURIComponent(t)}`;
        const chrome = GLib.find_program_in_path('google-chrome-stable');
        GLib.spawn_async(null, chrome ? [chrome, `--app=${url}`] : ['/usr/local/bin/we-web', url],
            null, GLib.SpawnFlags.DEFAULT, null);
    }
}
