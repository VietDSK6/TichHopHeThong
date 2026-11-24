import type { ColumnType } from 'antd/es/table';

export interface IColumn<T> extends Omit<ColumnType<T>, 'width'> {
	/** Required, so that columns keep a sensible size on narrow screens. */
	width: number;
}
