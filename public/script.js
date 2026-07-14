const canvas = document.querySelector("canvas");
const ctx = canvas.getContext("2d");
canvas.width = window.innerWidth;
canvas.height = window.innerHeight;

const font_size = 48;
// const math_font = `italic ${font_size}px serif`;
const math_font = `italic ${font_size}px "Cambria Math", "Times New Roman", "STIX Two Math", serif`;
// const text_font = `${font_size}px sans-serif`;
const text_font = `${font_size}px system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;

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

    const tokens = [];
    let i = 0;
    function next_with(type, size=1) {
        i += size;
        tokens.push({ type: type });
    }
    while (i < str.length) {
        if (is_alpha(str[i])) {
            let value = "";
            while (i < str.length && is_alpha(str[i])) {
                value += str[i++];
            }
            tokens.push({ type: "symbol", value: value });
        } else if (is_space(str[i])) {
            while (is_space(str[i])) i++;
            tokens.push({ type: "whitespace" });
        } else switch (str[i]) {
            case '+': { next_with("plus"); break; }
            case '-': { next_with("dash"); break; }
            case '*': { next_with("star"); break; }
            case '/': { next_with("slash"); break; }
            case '=': { next_with("equals"); break; }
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
    const tokens = [];
    for (let i = 0; i < raw_tokens.length; i++) {
        const current = raw_tokens[i];
        if (current.type === "whitespace") {
            const prev = tokens[tokens.length - 1];
            const next = raw_tokens[i + 1];
            if (prev && prev.type === "symbol" && next && next.type === "symbol") {
                tokens.push(current);
            }
        } else {
            tokens.push(JSON.parse(JSON.stringify(current)));
        }
    }

    const PRECEDENCE = {
        "whitespace": 40,
        "star": 30,
        "slash": 30,
        "plus": 20,
        "dash": 20,
        "equals": 10,
        "eof": 0,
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
        if (token.type === "symbol") {
            return { type: "symbol", value: token.value };
        }

        console.error(`unexpected token at start of expression: ${token.type}`);
        for (;;);
    }

    function left_denotation(token, left) {
        const prec = get_precedence(token);
        switch (token.type) {
            case "plus": return { type: "binop", op: { type: "plus", value: "+" }, lhs: left, rhs: parse_expression(prec) };
            case "dash": return { type: "binop", op: { type: "minus", value: "-" }, lhs: left, rhs: parse_expression(prec) };
            case "star": return { type: "binop", op: { type: "times", value: "*" }, lhs: left, rhs: parse_expression(prec) };
            case "slash": return { type: "binop", op: { type: "divide", value: "/" }, lhs: left, rhs: parse_expression(prec) };
            case "equals": return { type: "binop", op: { type: "equals", value: "=" }, lhs: left, rhs: parse_expression(prec - 1) };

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
                for (;;);
            }
        }
    }

    if (tokens.length === 0) return {};
    return parse_expression(0);
}

const MARGIN  = 50;
const PADDING = 10;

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
function outline_graph(node, sx = 0, sy = 0) {
    switch (node.type) {
        case "symbol": {
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.actualBoundingBoxAscent) + Math.abs(metrics.actualBoundingBoxDescent);
            return {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
            };
        }
        case "ws_list": {
            const items = [];
            let accum_x = sx;
            let w = 0;
            let h = 0;
            for (let i = 0; i < node.items.length; i++) {
                const item = outline_graph(node.items[i], accum_x, sy);
                accum_x += item.w + PADDING;
                w += item.w + PADDING;
                h = Math.max(h, item.h);
                items.push(item);
            }
            w -= PADDING;

            return {
                type: "ws_list",
                items: items,
                x: sx,
                y: sy,
                w: w,
                h: h,
            };
        }
        case "binop": {
            const lhs = outline_graph(node.lhs, sx, sy);
            const op = outline_graph(node.op, sx + lhs.w + PADDING, sy);
            const rhs = outline_graph(node.rhs, sx + lhs.w + op.w + 2 * PADDING, sy);

            return {
                type: "binop",
                op: op,
                lhs: lhs,
                rhs: rhs,
                x: sx,
                y: sy,
                w: lhs.w + op.w + rhs.w + 2 * PADDING,
                h: Math.max(lhs.h, rhs.h, op.h),
            };
        }
        case "plus":
        case "minus":
        case "times":
        case "divide":
        case "equals": {
            const metrics = ctx.measureText(node.value);
            const w = Math.abs(metrics.actualBoundingBoxLeft) + Math.abs(metrics.actualBoundingBoxRight);
            const h = Math.abs(metrics.actualBoundingBoxAscent) + Math.abs(metrics.actualBoundingBoxDescent);
            return {
                type: node.type,
                value: node.value,
                x: sx,
                y: sy,
                w: w,
                h: h,
            };
        }
        default: {
            console.error("unknown outline node type:", node.type);
        }
    }
}

function draw_graph(node, dx, dy) {
    switch (node.type) {
        case "symbol": {
            ctx.fillText(node.value, node.x + dx, node.y + dy);
            break;
        }
        case "ws_list": {
            for (const item of node.items) {
                draw_graph(item, item.x + dx, item.y + dy);
            }
            break;
        }
        case "binop": {
            draw_graph(node.lhs, dx, dy);
            draw_graph(node.rhs, dx, dy);
            draw_graph(node.op, dx, dy);
            break;
        }
        case "plus": { ctx.fillText('+', node.x + dx, node.y + dy); break; }
        case "minus": { ctx.fillText('-', node.x + dx, node.y + dy); break; }
        case "times": { ctx.fillText('*', node.x + dx, node.y + dy); break; }
        case "divide": { ctx.fillText('/', node.x + dx, node.y + dy); break; }
        case "equals": { ctx.fillText('=', node.x + dx, node.y + dy); break; }
        default: {
            console.error("unknown draw node type:", node.type);
        }
    }
}

function render(equation) {
    const tokens = tokenize(equation);
    console.log(tokens);

    const tree = parse(tokens);
    console.log(tree);

    const coord_graph = outline_graph(tree);
    console.log(coord_graph);

    const graph_dx = (canvas.width - coord_graph.w) / 2 - coord_graph.x;
    const graph_dy = MARGIN - coord_graph.y;
    draw_graph(coord_graph, graph_dx, graph_dy);
}

window.onload = () => {
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.textBaseline = "top"; 
    ctx.textAlign = "left";
    ctx.fillStyle = "white";
    ctx.font = math_font;

    const equation = String.raw`x+y=z`;
    render(equation);
};
