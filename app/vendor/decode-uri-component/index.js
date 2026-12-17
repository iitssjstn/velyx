'use strict';

// Same answers as decode-uri-component 0.2.x for valid input, in linear time for any input.
// Runs of %XX are decoded as one piece when they are valid UTF-8; otherwise each character is
// decoded from the longest valid run of at most 4 escapes (a UTF-8 character is at most 4 bytes),
// and an escape that starts no valid character stays as it is (a byte order mark and a lone %C2 become
// U+FFFD, as in the original).

var run = /(?:%[0-9a-fA-F]{2})+/g;

function tryDecode(text) {
	try {
		return decodeURIComponent(text);
	} catch (err) {
		return null;
	}
}

function decodeRun(text) {
	var whole = tryDecode(text);
	if (whole !== null) return whole;
	var escapes = text.match(/%[0-9a-fA-F]{2}/g);
	var out = '';
	var i = 0;
	while (i < escapes.length) {
		var done = false;
		for (var n = Math.min(4, escapes.length - i); n > 0; n--) {
			var piece = tryDecode(escapes.slice(i, i + n).join(''));
			if (piece !== null) {
				out += piece;
				i += n;
				done = true;
				break;
			}
		}
		if (!done) {
			// Case-sensitive, like the original.
			var pair = i + 1 < escapes.length ? escapes[i] + escapes[i + 1] : '';
			if (pair === '%FE%FF' || pair === '%FF%FE') {
				out += '\uFFFD\uFFFD';
				i += 2;
			} else {
				out += escapes[i] === '%C2' ? '\uFFFD' : escapes[i];
				i += 1;
			}
		}
	}
	return out;
}

module.exports = function (encodedURI) {
	if (typeof encodedURI !== 'string') {
		throw new TypeError('Expected `encodedURI` to be of type `string`, got `' + typeof encodedURI + '`');
	}
	try {
		encodedURI = encodedURI.replace(/\+/g, ' ');
		return decodeURIComponent(encodedURI);
	} catch (err) {
		return encodedURI.replace(run, decodeRun);
	}
};
