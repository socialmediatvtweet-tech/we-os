// WE OS: desktop with movable icons, files and widgets
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

const DEFAULT_APPS = [
    ['org.gnome.Nautilus.desktop'],
    ['google-chrome.desktop', 'firefox-esr.desktop'],
    ['org.gnome.Software.desktop'],
    ['org.gnome.Settings.desktop'],
];
const CELL_W = 126, CELL_H = 120;

export class Desktop {
    constructor() {
        this._path = GLib.build_filenamev([GLib.get_user_config_dir(), 'we-desktop.json']);
        this._load();
        this.actor = new St.Widget({reactive: true});
        this.actor.connect('button-press-event', (_a, e) => {
            if (e.get_button() === 3)
                this._menu(...e.get_coords(), null);
            return Clutter.EVENT_STOP;
        });
        // under all windows, above the wallpaper
        Main.layoutManager._backgroundGroup.add_child(this.actor);

        const dir = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        this._dir = dir && dir !== GLib.get_home_dir() ? Gio.File.new_for_path(dir) : null;
        if (this._dir) {
            this._monitor = this._dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            this._monitor.connect('changed', (_m, _f, _o, type) => {
                if (type === Gio.FileMonitorEvent.CREATED || type === Gio.FileMonitorEvent.DELETED ||
                    type === Gio.FileMonitorEvent.RENAMED)
                    this._render();
            });
        }
    }

    place(x, y, width, height) {
        this.actor.set_position(x, y);
        this.actor.set_size(width, height);
        Main.layoutManager._backgroundGroup.set_child_above_sibling(this.actor, null);
        this._render();
    }

    destroy() {
        this._endDrag();
        this._endEdit();
        if (this._clock)
            GLib.source_remove(this._clock);
        this._monitor?.cancel();
        this._popup?.destroy();
        this._cursor?.destroy();
        this.actor.destroy();
    }

    // --- saved layout ---
    _load() {
        try {
            const [, bytes] = GLib.file_get_contents(this._path);
            const data = JSON.parse(new TextDecoder().decode(bytes));
            if (!Array.isArray(data.items))
                throw new Error('bad layout');
            this._items = data.items;
            this._files = data.files ?? {};
        } catch {
            const apps = Shell.AppSystem.get_default();
            this._items = DEFAULT_APPS.map(ids => ids.find(id => apps.lookup_app(id))).filter(id => id)
                .map((id, i) => ({type: 'app', id, x: 16, y: 16 + i * CELL_H}));
            this._files = {};
        }
    }

    _save() {
        GLib.mkdir_with_parents(GLib.path_get_dirname(this._path), 0o755);
        GLib.file_set_contents(this._path, JSON.stringify({items: this._items, files: this._files}));
    }

    // --- drawing ---
    _render() {
        this._endDrag();
        this._endEdit();
        this.actor.destroy_all_children();
        this._clocks = [];
        this._items.forEach(item => {
            const actor = this._build(item);
            if (actor)
                this._addItem(actor, item, item);
        });
        this._renderFiles();
        this._tick();
    }

    _renderFiles() {
        if (!this._dir?.query_exists(null))
            return;
        const list = this._dir.enumerate_children('standard::name,standard::display-name,standard::icon,standard::is-hidden',
            Gio.FileQueryInfoFlags.NONE, null);
        let info, i = 0;
        while ((info = list.next_file(null))) {
            if (info.get_is_hidden())
                continue;
            const name = info.get_name();
            const rows = Math.max(1, Math.floor((this.actor.height - 16) / CELL_H));
            const pos = this._files[name] ??
                {x: 16 + CELL_W * (1 + Math.floor(i / rows)), y: 16 + CELL_H * (i % rows)};
            const uri = this._dir.get_child(name).get_uri();
            const actor = this._icon(new St.Icon({gicon: info.get_icon(), icon_size: 64}), info.get_display_name());
            actor.weOpen = () => Gio.AppInfo.launch_default_for_uri(uri, global.create_app_launch_context(0, -1));
            this._addItem(actor, pos, null, name);
            i++;
        }
        list.close(null);
    }

    _icon(image, text) {
        const box = new St.BoxLayout({vertical: true, style_class: 'we-app'});
        box.add_child(image);
        box.add_child(new St.Label({text, x_align: Clutter.ActorAlign.CENTER}));
        return box;
    }

    _build(item) {
        if (item.type === 'app') {
            const app = Shell.AppSystem.get_default().lookup_app(item.id);
            if (!app)
                return null;
            const actor = this._icon(app.create_icon_texture(64), app.get_name());
            actor.weOpen = () => app.activate();
            return actor;
        }
        const box = new St.BoxLayout({vertical: true, style_class: 'we-widget'});
        if (item.type === 'clock') {
            const time = new St.Label({style_class: 'we-time'});
            const date = new St.Label();
            box.add_child(time);
            box.add_child(date);
            this._clocks.push({time, date});
        } else if (item.type === 'calendar') {
            this._month(box);
        } else if (item.type === 'note') {
            box.add_style_class_name('we-note');
            box.add_child(new St.Label({text: _("Note")}));
            const entry = new St.Entry({text: item.text ?? '', hint_text: _("Write here…"), can_focus: true});
            const text = entry.clutter_text;
            text.single_line_mode = false;
            text.activatable = false;
            text.line_wrap = true;
            text.connect('text-changed', () => {
                item.text = entry.get_text();
                this._save();
            });
            box.add_child(entry);
            box.weEntry = entry;
        } else {
            return null;
        }
        return box;
    }

    _month(box) {
        const now = GLib.DateTime.new_now_local();
        box.add_child(new St.Label({text: now.format('%B %Y'), x_align: Clutter.ActorAlign.CENTER}));
        const first = GLib.DateTime.new_local(now.get_year(), now.get_month(), 1, 0, 0, 0);
        const days = first.add_months(1).add_days(-1).get_day_of_month();
        const skip = first.get_day_of_week() - 1;
        let row;
        for (let i = 0; i < skip + days; i++) {
            if (i % 7 === 0)
                box.add_child(row = new St.BoxLayout());
            const day = i - skip + 1;
            const cell = new St.Label({text: day > 0 ? `${day}` : '', style_class: 'we-day'});
            if (day === now.get_day_of_month())
                cell.add_style_class_name('today');
            row.add_child(cell);
        }
    }

    _tick() {
        if (this._clock)
            GLib.source_remove(this._clock);
        this._clock = 0;
        const update = () => {
            const now = GLib.DateTime.new_now_local();
            this._clocks.forEach(c => {
                c.time.text = now.format('%H:%M');
                c.date.text = now.format('%A %x');
            });
            return GLib.SOURCE_CONTINUE;
        };
        update();
        if (this._clocks.length)
            this._clock = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 5, update);
    }

    // --- mouse: click opens, drag moves, right click shows menu ---
    _addItem(actor, pos, item, file = null) {
        actor.reactive = true;
        actor.set_position(
            Math.max(0, Math.min(pos.x, this.actor.width - CELL_W)),
            Math.max(0, Math.min(pos.y, this.actor.height - CELL_H)));
        actor.connect('button-press-event', (_a, e) => {
            const [x, y] = e.get_coords();
            if (e.get_button() === 3) {
                if (item)
                    this._menu(x, y, item);
            } else if (e.get_button() === 1) {
                this._endDrag();
                this._drag = {actor, item, file, x, y, left: actor.x, top: actor.y, moved: false,
                    target: global.stage.get_event_actor(e)};
                this._drag.grab = global.stage.grab(actor);
            }
            return Clutter.EVENT_STOP;
        });
        actor.connect('motion-event', (_a, e) => {
            const d = this._drag;
            if (d?.actor !== actor)
                return Clutter.EVENT_PROPAGATE;
            const [x, y] = e.get_coords();
            d.moved ||= Math.hypot(x - d.x, y - d.y) > 8;
            if (d.moved) {
                actor.set_position(
                    Math.max(0, Math.min(d.left + x - d.x, this.actor.width - actor.width)),
                    Math.max(0, Math.min(d.top + y - d.y, this.actor.height - actor.height)));
            }
            return Clutter.EVENT_STOP;
        });
        actor.connect('button-release-event', () => {
            const d = this._drag;
            if (d?.actor !== actor)
                return Clutter.EVENT_PROPAGATE;
            this._endDrag();
            if (d.moved) {
                const where = {x: Math.round(actor.x), y: Math.round(actor.y)};
                if (d.item)
                    Object.assign(d.item, where);
                else
                    this._files[d.file] = where;
                this._save();
            } else if (actor.weEntry) {
                this._edit(actor.weEntry);
            } else {
                actor.weOpen?.();
            }
            return Clutter.EVENT_STOP;
        });
        this.actor.add_child(actor);
    }

    _endDrag() {
        this._drag?.grab.dismiss();
        this._drag = null;
    }

    _edit(entry) {
        this._endEdit();
        this._editGrab = Main.pushModal(entry, {actionMode: Shell.ActionMode.NORMAL});
        entry.grab_key_focus();
        this._editId = entry.connect('captured-event', (_a, e) => {
            const escape = e.type() === Clutter.EventType.KEY_PRESS && e.get_key_symbol() === Clutter.KEY_Escape;
            const outside = e.type() === Clutter.EventType.BUTTON_PRESS &&
                !entry.contains(global.stage.get_event_actor(e));
            if (!escape && !outside)
                return Clutter.EVENT_PROPAGATE;
            this._endEdit();
            return Clutter.EVENT_STOP;
        });
        this._editing = entry;
    }

    _endEdit() {
        if (!this._editing)
            return;
        this._editing.disconnect(this._editId);
        Main.popModal(this._editGrab);
        this._editing = this._editGrab = null;
        global.stage.set_key_focus(null);
    }

    _menu(x, y, item) {
        this._popup?.destroy();
        this._cursor?.destroy();
        this._cursor = new St.Widget({x, y, width: 1, height: 1});
        Main.uiGroup.add_child(this._cursor);
        const menu = this._popup = new PopupMenu.PopupMenu(this._cursor, 0, St.Side.TOP);
        Main.uiGroup.add_child(menu.actor);
        menu.actor.hide();
        const manager = new PopupMenu.PopupMenuManager(this.actor);
        manager.addMenu(menu);

        // rebuild only after the menu has finished handling the click
        const change = fn => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            fn();
            this._save();
            this._render();
            return GLib.SOURCE_REMOVE;
        });
        const at = {
            x: Math.round(x - this.actor.x),
            y: Math.round(y - this.actor.y),
        };
        if (item) {
            menu.addAction(_("Remove from desktop"), () => change(() => {
                this._items = this._items.filter(i => i !== item);
            }));
        } else {
            const apps = new PopupMenu.PopupSubMenuMenuItem(_("Add app"));
            Gio.AppInfo.get_all().filter(a => a.should_show())
                .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()))
                .forEach(a => apps.menu.addAction(a.get_display_name(),
                    () => change(() => this._items.push({type: 'app', id: a.get_id(), ...at}))));
            menu.addMenuItem(apps);
            const widgets = new PopupMenu.PopupSubMenuMenuItem(_("Add widget"));
            [['clock', _("Clock")], ['calendar', _("Calendar")], ['note', _("Note")]].forEach(([type, name]) =>
                widgets.menu.addAction(name, () => change(() => this._items.push({type, ...at}))));
            menu.addMenuItem(widgets);
            menu.addAction(_("Change wallpaper"), () =>
                Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop')?.activate());
        }
        menu.open();
    }
}
