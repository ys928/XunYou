import js from '@eslint/js';
import pluginVue from 'eslint-plugin-vue';
import { defineConfigWithVueTs, vueTsConfigs } from '@vue/eslint-config-typescript';

export default defineConfigWithVueTs(
	{
		ignores: ['dist/**', 'src-tauri/**', 'node_modules/**'],
	},
	js.configs.recommended,
	pluginVue.configs['flat/recommended'],
	vueTsConfigs.recommended,
	{
		rules: {
			// Single-file components in this project use single-word names
			// (View, Titlebar, Statusbar, ...).
			'vue/multi-word-component-names': 'off',
			// Existing codebase closes tags without self-closing syntax in places;
			// keep it a warning so lint stays green while the code is migrated.
			'vue/html-self-closing': 'warn',
			'vue/max-attributes-per-line': 'off',
			'vue/singleline-html-element-content-newline': 'off',
			'vue/html-indent': 'off',
			'vue/html-closing-bracket-newline': 'off',
			'vue/attributes-order': 'off',
			'vue/first-attribute-linebreak': 'off',
			'vue/block-order': 'off',
			// Local book reader: EPUB/HTML rendering requires v-html on trusted file content.
			'vue/no-v-html': 'off',
			'@typescript-eslint/no-explicit-any': 'off',
			'@typescript-eslint/no-unused-vars': [
				'error',
				{
					argsIgnorePattern: '^_',
					varsIgnorePattern: '^_',
				},
			],
		},
	},
);
