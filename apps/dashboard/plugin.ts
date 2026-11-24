import type { IApi } from '@umijs/max';

/** Umi's default page blocks zooming and declares no language; both matter for accessibility. */
export default (api: IApi) => {
	api.modifyHTML(($) => {
		$('html').attr('lang', 'vi');
		$('meta[name="viewport"]').attr('content', 'width=device-width, initial-scale=1');
		return $;
	});
};
