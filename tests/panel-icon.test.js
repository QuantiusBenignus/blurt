// Panel-indicator tests, runnable without GNOME Shell:
//
//     node tests/panel-icon.test.js
//
// extension.js can only be imported inside GNOME Shell (gi:// and
// resource:/// imports), so these tests exercise the relevant pieces
// extracted verbatim from the source with mocked St/Gio objects, and
// check that extension.js and stylesheet.css agree with each other.
// They do not replace enabling the extension in a real shell session.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const extensionJs = fs.readFileSync(path.join(root, 'extension.js'), 'utf8');
const stylesheetCss = fs.readFileSync(path.join(root, 'stylesheet.css'), 'utf8');

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log(`ok ${passed} - ${name}`);
}

// --- Style-class constants -------------------------------------------------

const styles = {};
for (const name of ['STYLE_NORMAL', 'STYLE_RECORDING', 'STYLE_ERROR']) {
    const match = extensionJs.match(new RegExp(`const ${name} = '([^']+)';`));
    assert.ok(match, `${name} constant not found in extension.js`);
    styles[name] = match[1];
}

test('state style classes are the *-icon classes', () => {
    assert.deepEqual(styles, {
        STYLE_NORMAL: 'si-icon',
        STYLE_RECORDING: 'i-icon',
        STYLE_ERROR: 'e-icon',
    });
});

test('no leftover glyph label code', () => {
    assert.ok(!extensionJs.includes('_iconLabel'), '_iconLabel still referenced');
    assert.ok(!extensionJs.includes('St.Label'), 'St.Label still constructed');
    assert.ok(!extensionJs.includes('\\u{1E04}'), 'U+1E04 glyph still used as text');
    assert.ok(!stylesheetCss.includes('-label'), '*-label classes remain in stylesheet.css');
});

// --- Indicator construction, extracted verbatim ----------------------------

test('indicator is an St.Icon with insert-text-symbolic at panel size', () => {
    const match = extensionJs.match(/this\._indicatorIcon = new St\.Icon\(\{[\s\S]*?\}\);/);
    assert.ok(match, 'St.Icon construction not found in extension.js');

    const constructed = [];
    class MockIcon {
        constructor(props) {
            this.props = props;
            constructed.push(this);
        }
    }
    const St = {Icon: MockIcon};
    const Gio = {Icon: {new_for_string: name => ({iconName: name})}};
    const STYLE_NORMAL = styles.STYLE_NORMAL;
    const self = {};
    // The extracted statement assigns to `this._indicatorIcon`.
    new Function('St', 'Gio', 'STYLE_NORMAL', match[0]).call(self, St, Gio, STYLE_NORMAL);

    assert.equal(constructed.length, 1);
    assert.equal(self._indicatorIcon, constructed[0]);
    // insert-text, not a microphone: dictation inserts text into the focused
    // field, and a mic glyph would collide with GNOME's mic-in-use indicator.
    assert.deepEqual(constructed[0].props.gicon, {iconName: 'insert-text-symbolic'});
    assert.equal(constructed[0].props.style_class, 'si-icon');
    assert.equal(constructed[0].props.icon_size, 16);
});

test('indicator icon is added to the panel button and cleared on disable', () => {
    assert.ok(extensionJs.includes('this._indicator.add_child(this._indicatorIcon);'));
    assert.ok(extensionJs.includes('this._indicatorIcon = null;'));
});

// --- _updateIndicatorStyle, extracted verbatim -----------------------------

test('_updateIndicatorStyle transitions classes and is null-safe', () => {
    const match = extensionJs.match(/_updateIndicatorStyle\(styleClassName\) \{[\s\S]*?\n    \}/);
    assert.ok(match, '_updateIndicatorStyle method not found in extension.js');

    const widget = {
        styleClass: null,
        set_style_class_name(name) { this.styleClass = name; },
        get_style_class_name() { return this.styleClass; },
    };
    const self = {_indicatorIcon: widget};
    const method = new Function(`return ({${match[0]}})._updateIndicatorStyle;`)();

    method.call(self, styles.STYLE_NORMAL);
    assert.equal(widget.get_style_class_name(), 'si-icon');
    method.call(self, styles.STYLE_RECORDING);
    assert.equal(widget.get_style_class_name(), 'i-icon');
    method.call(self, styles.STYLE_ERROR);
    assert.equal(widget.get_style_class_name(), 'e-icon');

    self._indicatorIcon = null; // as after disable()
    assert.doesNotThrow(() => method.call(self, styles.STYLE_NORMAL));
});

test('all state checks read the icon style class', () => {
    const checks = extensionJs.match(/this\._indicatorIcon\?\.get_style_class_name\(\)/g) || [];
    assert.equal(checks.length, 3);
});

// --- Stylesheet coherence ----------------------------------------------------

function cssRule(css, className) {
    const match = css.match(new RegExp(`\\.${className} \\{([^}]*)\\}`));
    assert.ok(match, `.${className} rule not found in stylesheet.css`);
    return match[1];
}

test('every JS state class exists in CSS with its original colour', () => {
    assert.match(cssRule(stylesheetCss, styles.STYLE_NORMAL), /color:\s*white;/);
    assert.match(cssRule(stylesheetCss, styles.STYLE_RECORDING), /color:\s*yellow;/);
    assert.match(cssRule(stylesheetCss, styles.STYLE_ERROR), /color:\s*red;/);
});

test('icon classes only tint; no glyph-taming font metrics remain', () => {
    for (const className of Object.values(styles)) {
        const rule = cssRule(stylesheetCss, className);
        assert.ok(!/font-size|padding|border-radius/.test(rule),
            `.${className} still carries label layout properties: ${rule}`);
    }
});

console.log(`\n${passed} tests passed`);
