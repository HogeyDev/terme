const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

const BASE_FONT_SIZE = 64;
// const math_font = `italic ${font_size}px serif`;
const math_font = font_size => `italic ${Math.floor(font_size)}px serif`;
// const text_font = `${font_size}px sans-serif`;
const text_font = font_size => `${Math.floor(font_size)}px sans-serif`;

function pixel_to_font_size(c, h, gen, fs = BASE_FONT_SIZE) {
    ctx.font = gen(fs);
    const metrics = ctx.measureText(c);
    const height = Math.abs(metrics.actualBoundingBoxAscent) + Math.abs(metrics.actualBoundingBoxDescent);
    return Math.ceil(h / height * fs);
}

/** @typedef {Object} Token
    * @property {string} type
    * @property {string} value
    */

/**
    * @param {string} str
    * @returns {Array<Token>}
    */
function tokenize(str) {
    const IS_ALPHA = new Uint8Array(128);
    for (let i = 65; i <= 90; i++) IS_ALPHA[i] = 1;
    for (let i = 97; i <= 122; i++) IS_ALPHA[i] = 1;
    function is_alpha(c) {
        const code = c.charCodeAt(0);
        return IS_ALPHA[code];
    }
    function is_space(c) {
        return /^\s*$/.test(c);
    }
    function is_num(c) {
        return /^[0-9]+$/.test(c);
    }

    const tokens = [];
    let i = 0;
    function next_with(type, val=null, size=1) {
        i += size;
        tokens.push({ type: type, value: val });
    }
    while (i < str.length) {
        if (str[i] == '\"') {
            i++;
            let value = "";
            while (str[i++] != '\"') {
                value += str[i-1];
            }
            tokens.push({ type: "text", value: value });
        } else if (is_alpha(str[i])) {
            let value = "";
            while (i < str.length && is_alpha(str[i])) {
                value += str[i++];
            }
            tokens.push({ type: "symbol", value: value });
        } else if (is_num(str[i])) {
            let value = "";
            while (i < str.length && is_num(str[i])) {
                value += str[i++];
            }
            tokens.push({ type: "number", value: value });
        } else if (is_space(str[i])) {
            while (is_space(str[i])) i++;
            tokens.push({ type: "whitespace" });
        } else switch (str[i]) {
            case '+': { next_with("plus"); break; }
            case '-': { next_with("dash"); break; }
            case '*': { next_with("star"); break; }
            case '/': { next_with("slash"); break; }
            case '=': { next_with("equals"); break; }
            case '^': { next_with("caret"); break; }
            case '_': { next_with("underscore"); break; }
            case '`': { next_with("backtick"); break; }
            case '#': { next_with("hash"); break; }
            case '(': { next_with("lparen", '('); break; }
            case ')': { next_with("rparen", ')'); break; }
            default: {
                console.error("no parse method found for this character:", str[i]);
                return [];
            }
        }
    }

    return tokens;
}

/**
    * @param {Token[]} raw_tokens
    * @returns {Object}
    */
function parse(raw_tokens) {
    const LISTABLE = ["text", "symbol", "number"];
    const tokens = [];
    for (let i = 0; i < raw_tokens.length; i++) {
        const current = raw_tokens[i];
        if (current.type === "whitespace") {
            const prev = tokens[tokens.length - 1];
            const next = raw_tokens[i + 1];
            if (prev && LISTABLE.includes(prev.type) && next && LISTABLE.includes(next.type)) {
                tokens.push(current);
            }
        } else {
            tokens.push(JSON.parse(JSON.stringify(current)));
        }
    }

    const PRECEDENCE = {
        "whitespace": 40,
        "underscore": 35,
        "caret": 35,
        "unary": 32,
        "star": 30,
        "slash": 30,
        "plus": 20,
        "dash": 20,
        "equals": 10,
        "lparen": 5,
        "backtick": 0,
        "eof": -1,
    };

    let index = 0;
    function peek() { return tokens[index] || { type: "eof" }; }
    function next() { return tokens[index++] || { type: "eof" }; }

    function get_precedence(token) {
        return PRECEDENCE[token.type] || 0;
    }

    function parse_expression(precedence = 0) {
        let token = next();
        let left = null_denotation(token);

        while (precedence < get_precedence(peek())) {
            token = next();
            left = left_denotation(token, left);
        }

        return left;
    }

    function null_denotation(token) {
        if (["symbol", "number", "text"].includes(token.type)) {
            return { type: token.type, value: token.value };
        }

        if (token.type === "backtick") {
            return do_backtick();
        }

        if (token.type === "lparen") {
            return do_grouping('(', ')');
        }

        if (token.type === "dash") {
            return { type: "unary", op: { type: "minus", value: "-" }, child: parse_expression(get_precedence("minus")) };
        }

        console.error(`unexpected token at start of expression: ${token.type}`);
    }

    function do_backtick() {
        const child = parse_expression(0);
        if (next().type !== "backtick") {
            console.error("never closed backtick");
            return {};
        }
        return child;
    }

    function do_grouping(open, close) {
        const child = parse_expression(0);
        if (next().value !== close) {
            console.error(`never closed grouping: '${open}' should have a matching '${close}'`);
            return {};
        }
        return { type: "grouping", open: open, close: close, child: child };
    }

    function left_denotation(token, left) {
        const prec = get_precedence(token);
        switch (token.type) {
            case "plus": return { type: "binop", op: { type: "plus", value: "+" }, lhs: left, rhs: parse_expression(prec) };
            case "dash": return { type: "binop", op: { type: "minus", value: "-" }, lhs: left, rhs: parse_expression(prec) };
            case "star": return { type: "binop", op: { type: "times", value: "*" }, lhs: left, rhs: parse_expression(prec) };
            case "slash": return { type: "binop", op: { type: "divide", value: "/" }, lhs: left, rhs: parse_expression(prec) };
            case "equals": return { type: "binop", op: { type: "equals", value: "=" }, lhs: left, rhs: parse_expression(prec - 1) };
            case "caret": {
                left.super = parse_expression(prec);
                return left;
            }
            case "underscore": {
                left.sub = parse_expression(prec);
                return left;
            }
            case "backtick": return do_backtick();
            case "lparen": return do_grouping('(', ')');

            case "whitespace": {
                const right = parse_expression(prec);
                if (left.type === "ws_list") {
                    left.items.push(right);
                    return left;
                }
                return { type: "ws_list", items: [left, right] };
            }
            default: {
                console.error(`unexpected infix token: ${token.type}`);
            }
        }
    }

    if (tokens.length === 0) return {};
    return parse_expression(0);
}

const MARGIN        = 50;
const PADDING       = 10;
const MICRO_PADDING = PADDING / 5;

/**
    * @typedef {Object} DrawGraph
    * @property {Object} value
    * @property {number} x
    * @property {number} y
    * @property {number} w
    */

/**
    * @param {Object} node
    * @returns {Object}
    */
function outline_graph(node, sx = 0, sy = 0, size = 1) {
    console.log(node);
    let outline;
    switch (node.type) {
        case "symbol": {
            ctx.font = math_font(BASE_FONT_SIZE * size);
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.fontBoundingBoxAscent) + Math.abs(metrics.fontBoundingBoxDescent);
            outline = {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
                size: size,
            };
            break;
        }
        case "text": {
            ctx.font = text_font(BASE_FONT_SIZE * size);
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.fontBoundingBoxAscent) + Math.abs(metrics.fontBoundingBoxDescent);
            outline = {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
                size: size,
            };
            break;
        }
        case "number": {
            ctx.font = math_font(BASE_FONT_SIZE * size);
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.fontBoundingBoxAscent) + Math.abs(metrics.fontBoundingBoxDescent);
            outline = {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
                size: size,
            };
            break;
        }
        case "ws_list": {
            const items = [];
            let accum_x = sx;
            let w = 0;
            let h = 0;
            for (let i = 0; i < node.items.length; i++) {
                const item = outline_graph(node.items[i], accum_x, sy, size);
                accum_x += item.w + PADDING * size;
                w += item.w + PADDING * size;
                h = Math.max(h, item.h);
                items.push(item);
            }
            w -= PADDING * size;

            outline = {
                type: "ws_list",
                items: items,
                x: sx,
                y: sy,
                w: w,
                h: h,
                size: size,
            };
            break;
        }
        case "unary": {
            const op = outline_graph(node.op, sx, sy, size);
            const child = outline_graph(node.child, sx + op.w + MICRO_PADDING * size, sy, size);

            outline = {
                type: "unary",
                op: op,
                child: child,
                x: sx,
                y: sy,
                w: op.w + child.w + MICRO_PADDING * size,
                h: Math.max(op.h, child.h),
                size: size,
            };
            break;
        }
        case "binop": {
            const lhs = outline_graph(node.lhs, sx, sy, size);
            const op = outline_graph(node.op, sx + lhs.w + PADDING * size, sy, size);
            const rhs = outline_graph(node.rhs, sx + lhs.w + op.w + 2 * PADDING * size, sy, size);

            outline = {
                type: "binop",
                op: op,
                lhs: lhs,
                rhs: rhs,
                x: sx,
                y: sy,
                w: lhs.w + op.w + rhs.w + 2 * PADDING * size,
                h: Math.max(lhs.h, rhs.h, op.h),
                size: size,
            };
            break;
        }
        case "plus":
        case "minus":
        case "times":
        case "divide":
        case "equals": {
            ctx.font = math_font(BASE_FONT_SIZE * size);
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.fontBoundingBoxAscent) + Math.abs(metrics.fontBoundingBoxDescent);
            outline = {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
                size: size,
            };
            break;
        }
        case "grouping": {
            ctx.font = math_font(BASE_FONT_SIZE * size);
            const pre_metrics = ctx.measureText(node.open);
            const pre_height = Math.abs(pre_metrics.fontBoundingBoxAscent) + Math.abs(pre_metrics.fontBoundingBoxDescent);

            const molten_child = outline_graph(node.child, 0, 0, size);
            const f_size = pixel_to_font_size(node.open, molten_child.h, math_font);
            ctx.font = math_font(f_size);

            const open_metrics = ctx.measureText(node.open);
            const open_w = Math.abs(open_metrics.actualBoundingBoxLeft) + Math.abs(open_metrics.actualBoundingBoxRight);
            const open_h = Math.abs(open_metrics.fontBoundingBoxAscent) + Math.abs(open_metrics.fontBoundingBoxDescent);
            const centering_offset = (pre_height - open_h) / 2;

            const close_metrics = ctx.measureText(node.close);
            const close_w = Math.abs(close_metrics.actualBoundingBoxLeft) + Math.abs(close_metrics.actualBoundingBoxRight);
            const close_h = Math.abs(close_metrics.fontBoundingBoxAscent) + Math.abs(close_metrics.fontBoundingBoxDescent);

            const child = outline_graph(node.child, sx + open_w + MICRO_PADDING, sy, size);

            outline = {
                type: "grouping",
                open: {
                    value: node.open,
                    x: sx,
                    y: sy + centering_offset,
                    w: open_w,
                    h: open_h,
                },
                close: {
                    value: node.close,
                    x: sx + open_w + child.w + 2 * MICRO_PADDING,
                    y: sy + centering_offset,
                    w: close_w,
                    h: close_h,
                },
                child: child,
                f_size: f_size,
                x: sx,
                y: sy + centering_offset,
                w: open_w + MICRO_PADDING + child.w + MICRO_PADDING + close_w,
                h: Math.max(open_h, child.h, close_h),
            }

            break;
        }
        default: {
            console.error("unknown outline node type:", node.type);
        }
    }

    let super_w = 0;
    if (node.super !== undefined) {
        outline.super = outline_graph(node.super, outline.x + outline.w + MICRO_PADDING, outline.y, size * 0.5);
        super_w = outline.super.w + MICRO_PADDING;
    }
    let sub_w = 0;
    if (node.sub !== undefined) {
        outline.sub = outline_graph(node.sub, outline.x + outline.w + MICRO_PADDING, outline.y, size * 0.5);
        outline.sub.y = outline.y + outline.h - outline.sub.h;
        super_w = outline.sub.w + MICRO_PADDING;
    }

    outline.w += Math.max(super_w, sub_w);

    return outline;
}

function draw_graph(node, dx, dy) {
    switch (node.type) {
        case "text": {
            ctx.font = text_font(BASE_FONT_SIZE * node.size);
            ctx.fillText(node.value, node.x + dx, node.y + dy);
            break;
        }
        case "symbol": {
            ctx.font = math_font(BASE_FONT_SIZE * node.size);
            ctx.fillText(node.value, node.x + dx, node.y + dy);
            break;
        }
        case "number": {
            ctx.font = math_font(BASE_FONT_SIZE * node.size);
            ctx.fillText(node.value, node.x + dx, node.y + dy);
            break;
        }
        case "ws_list": {
            for (const item of node.items) {
                draw_graph(item, dx, dy);
            }
            break;
        }
        case "unary": {
            draw_graph(node.child, dx, dy);
            draw_graph(node.op, dx, dy);
            break;
        }
        case "binop": {
            draw_graph(node.lhs, dx, dy);
            draw_graph(node.rhs, dx, dy);
            draw_graph(node.op, dx, dy);
            break;
        }
        case "plus":
        case "minus":
        case "times":
        case "divide":
        case "equals": {
            ctx.font = math_font(BASE_FONT_SIZE * node.size);
            ctx.fillText(node.value, node.x + dx, node.y + dy);
            break;
        }
        case "grouping": {
            ctx.font = math_font(node.f_size);
            ctx.fillText(node.open.value, node.open.x + dx, node.open.y + dy);
            ctx.fillText(node.close.value, node.close.x + dx, node.close.y + dy);
            draw_graph(node.child, dx, dy);
            break;
        }
        default: {
            console.error("unknown draw node type:", node.type);
        }
    }
    if (node.super !== undefined) {
        draw_graph(node.super, dx, dy);
    }
    if (node.sub !== undefined) {
        draw_graph(node.sub, dx, dy);
    }
}

function wireframe(node, dx, dy) {
    console.log(`WF REQUEST +(${dx}, ${dy}):`, node);
    const WF_SIZE = 2;

    ctx.strokeStyle = "red";
    ctx.lineWidth = WF_SIZE;
    ctx.strokeRect(node.x + dx, node.y + dy, node.w, node.h);

    switch (node.type) {
        case "symbol":
        case "number":
        case "plus":
        case "minus":
        case "times":
        case "divide":
        case "equals": {
            break;
        }
        case "ws_list": {
            for (const item of node.items) {
                wireframe(item, dx, dy);
            }
            break;
        }
        case "binop": {
            wireframe(node.lhs, dx, dy);
            wireframe(node.rhs, dx, dy);
            wireframe(node.op, dx, dy);
            break;
        }
        default: {
            console.error("unknown draw node type:", node.type);
        }
    }
    if (node.super !== undefined) {
        wireframe(node.super, dx, dy);
    }
    if (node.sub !== undefined) {
        wireframe(node.sub, dx, dy);
    }
}

function render(equation) {
    const tokens = tokenize(equation);
    console.log(tokens);
    
    const tok_lines = [[]];
    for (const t of tokens) {
        if (t.type == "hash") tok_lines.push([]);
        else tok_lines[tok_lines.length - 1].push(t);
    }
    console.log(tok_lines);

    const trees = tok_lines.map(line => parse(line));
    console.log(trees);

    const coord_graphs = trees.map(tree => outline_graph(tree));
    console.log(coord_graphs);

    let accum_y = 0;
    for (let i = 0; i < coord_graphs.length; i++) {
        const coord_graph = coord_graphs[i];
        const graph_dx = (canvas.width - coord_graph.w) / 2 - coord_graph.x;
        const graph_dy = MARGIN - coord_graph.y + accum_y;
        accum_y += coord_graph.h;
        // const graph_dy = (canvas.height - coord_graph.h) / 2 - coord_graph.y;
        draw_graph(coord_graph, graph_dx, graph_dy);
        // wireframe(coord_graph, graph_dx, graph_dy);
    }
}

// const equation = String.raw`a+b=c`;
// const equation = String.raw`a^2_0+b^2_0=c^2_0`;
let equation = "x^`y^`z^w``";
function render_eq() {
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "top"; 
    ctx.textAlign = "left";
    ctx.fillStyle = "white";

    render(equation);
}

window.onload = render_eq;

let form_open = false;
let tb;

window.onkeydown = (e) => {
    if (e.key == "Escape") {
        if (form_open) {
            equation = tb.value;
            document.body.removeChild(tb);
            form_open = false;

            render_eq();
        } else {
            form_open = true;
            tb = document.createElement("textarea");
            tb.style.backgroundColor = "black";
            tb.style.color = "white";
            tb.style.fontSize = "48px";
            tb.style.width = "90%";
            tb.style.border = "1px solid white"
            tb.style.position = "absolute";
            tb.style.left = "50%";
            tb.style.top = "50%";
            tb.style.transform = "translate(-50%, -50%)";
            tb.style.padding = "20px";
            tb.style.resize = "vertical";
            tb.style.overflowY = "hidden";
            tb.style.boxSizing = "border-box";
            tb.rows = "1";
            tb.oninput = () => {
                tb.style.height = "auto";
                tb.style.height = tb.scrollHeight + "px";
            }
            tb.value = equation;

            document.body.appendChild(tb);
            tb.oninput();
            tb.focus();
        }
    }
}
